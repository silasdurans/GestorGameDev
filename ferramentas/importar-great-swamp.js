// Importa o projeto Godot "The Great Swamp" para o GameDev+.
//
//   npm run importar:great-swamp -- [caminho do projeto] [--substituir]
//
// Lê project.godot, os docs de design e o histórico do git do projeto, copia
// imagens e modelos para data/uploads e cria: o jogo (pitch e capa), o kanban
// (etapas já feitas a partir do git + pendências dos docs), os personagens
// (foto, modelo .glb e ficha), o mural de referências e o diário.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { db, UPLOAD_DIR } = require('../db');

const args = process.argv.slice(2);
const replace = args.includes('--substituir');
const ROOT = path.resolve(args.find((a) => !a.startsWith('--')) || 'C:/Users/Silas Durans/Documents/Godot/Games/TheGreatSwamp');

if (!fs.existsSync(path.join(ROOT, 'project.godot'))) {
  console.error(`Não achei project.godot em ${ROOT}`);
  process.exit(1);
}

const projectName = fs.readFileSync(path.join(ROOT, 'project.godot'), 'utf8').match(/config\/name="([^"]+)"/)?.[1] || 'The Great Swamp';

const run = (sql, ...a) => db.prepare(sql).run(...a);
const one = (sql, ...a) => db.prepare(sql).get(...a);
const all = (sql, ...a) => db.prepare(sql).all(...a);

// --- Jogo já existe? ---------------------------------------------------
// Vazio (só criado pela interface): é preenchido, mantendo nome, ícone, gênero e etapa.
// Com conteúdo: só é substituído com --substituir.

let existing = one('SELECT * FROM games WHERE name = ?', projectName);
const hasContent = existing && ['cards', 'board_items', 'characters', 'notes']
  .some((t) => one(`SELECT COUNT(*) AS n FROM ${t} WHERE game_id = ?`, existing.id).n > 0);
if (hasContent && !replace) {
  console.error(`"${projectName}" já existe no GameDev+ com conteúdo (id ${existing.id}). Use --substituir para apagar e importar de novo.`);
  process.exit(1);
}
if (existing && hasContent) {
  const files = [
    ...all('SELECT cover AS f FROM games WHERE id = ?', existing.id),
    ...all('SELECT filename AS f FROM board_items WHERE game_id = ?', existing.id),
    ...all('SELECT photo AS f FROM characters WHERE game_id = ?', existing.id),
    ...all('SELECT model AS f FROM characters WHERE game_id = ?', existing.id),
  ].map((r) => r.f).filter(Boolean);
  run('DELETE FROM games WHERE id = ?', existing.id);
  files.forEach((f) => fs.rmSync(path.join(UPLOAD_DIR, f), { force: true }));
  console.log(`Removida a importação anterior (id ${existing.id}).`);
  existing = null;
}

// --- Arquivos ----------------------------------------------------------

const copied = new Map();
function copy(rel) {
  if (copied.has(rel)) return copied.get(rel);
  const src = path.join(ROOT, rel);
  if (!fs.existsSync(src)) {
    console.warn(`  ! arquivo não encontrado: ${rel}`);
    return null;
  }
  const name = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${path.extname(rel).toLowerCase()}`;
  fs.copyFileSync(src, path.join(UPLOAD_DIR, name));
  copied.set(rel, name);
  return name;
}

// Datas do git (ISO com fuso) para o formato UTC que o SQLite usa.
const sqlDate = (iso) => new Date(iso).toISOString().slice(0, 19).replace('T', ' ');

function gitLog() {
  try {
    const out = execFileSync('git', ['-C', ROOT, 'log', '--reverse', '--format=%aI%x1f%s%x1f%b%x1e'], { encoding: 'utf8' });
    return out.split('\x1e').map((s) => s.trim()).filter(Boolean).map((entry) => {
      const [date, subject, body = ''] = entry.split('\x1f');
      const clean = body.split('\n').filter((l) => !/^Co-Authored-By:/i.test(l)).join('\n').trim();
      return { date, subject, body: clean };
    });
  } catch {
    console.warn('  ! não consegui ler o git do projeto; o diário e as etapas feitas ficam vazios');
    return [];
  }
}

function labelFor(subject) {
  const s = subject.toLowerCase();
  if (/design|documento|readme/.test(s)) return 'design';
  if (/\bsons?\b|música|musica|ambiência/.test(s)) return 'audio';
  if (/arte|modelo/.test(s)) return 'arte';
  return 'tarefa';
}

// --- Conteúdo ----------------------------------------------------------

const PITCH = `Uma mosca com uma adaga atravessa um pântano colossal para enfrentar cinco gigantes adormecidos. Linear e monumental: um caminho só, guiado por luz e paisagem, com vistas enormes e cinco lutas que são o coração do jogo.

Pilares
1. Escala: a mosca é minúscula; grama vira floresta, uma tampinha vira banco.
2. O voo é a arma: a mosca não escala os gigantes, voa e pousa neles. A energia de voo é a tensão de toda luta.
3. Silêncio e peso: exploração quieta; a música só chega com os gigantes.
4. Um caminho que guia sem parecer corredor: paredes naturais e luz como guia.
5. Um ciclo: outras moscas vieram antes, e os restos delas contam a história.

Referências de sensação: Shadow of the Colossus e Hellblade.
Estrutura: 5 capítulos (fogueira → travessia → arena do gigante → fogueira). Duração alvo de 2,5 a 4 horas.
Tecnologia: Godot 4.7 (Forward+, Jolt Physics). Low-poly toon sem texturas, modelos gerados por script no Blender, sons sintetizados em Python.
Estado: v0.1, vertical slice do acampamento até a derrota do Sapo.

Projeto: ${ROOT.replace(/\\/g, '/')}
Repositório: github.com/silasdurans/TheGreatSwamp`;

const TODO = [
  { label: 'tarefa', title: 'Medir desempenho na Iris Xe (meta: 60 fps)', description: 'Critério do vertical slice. O gargalo conhecido é a quantidade de pixels, não a geometria. Névoa densa, visibility_range e uma cena por capítulo ajudam.' },
  { label: 'design', title: 'O Sapo visto do mirante não impressiona', description: 'Ele aparece a 488 m, pequeno no centro da tela.\n\nOpções: aproximar a arena (encurtar o Remanso ou o Gargalo), deixar o mirante mais alto ou aumentar o Sapo. Decidir jogando.' },
  { label: 'design', title: 'Vão tenso do Remanso: subir de 32 para 38 m?', description: 'O voo máximo medido foi ~50 m em ~11 s (o documento previa 40 m). O vão de 32 m ficou com mais folga do que o previsto.' },
  { label: 'tarefa', title: 'Zumbido: habilidade ganha depois do Sapo', description: 'Um zumbido que chama a atenção do gigante. Serve para atrair ataques para onde a mosca quer. Necessário no capítulo do Caramujo.' },
  { label: 'tarefa', title: 'Arco com flechas de espinho', description: 'Segunda arma, achada no acampamento abandonado do Taboal da Aranha. Não fere gigantes: provoca, atrai e alcança o que a adaga não alcança. Não dá para atirar voando; flechas limitadas (~6).\n\nO que custa:\n- modo de mira sobre o ombro\n- física do projétil e acertos\n- animações de puxar, segurar e soltar\n- modelos do arco, aljava e espinho\n- coleta e contagem no HUD' },
  { label: 'design', title: 'Capítulo 2: O Caramujo (A Concha)', description: 'Arena: um tronco caído e podre que sobe em espiral. Ensina a controlar a energia de voo.' },
  { label: 'design', title: 'Capítulo 3: A Carpa (O Fundo)', description: 'Arena: água escura e funda com galhos e lixo boiando. Ensina a ler o ambiente e acertar o tempo.' },
  { label: 'design', title: 'Capítulo 4: A Garça (O Bico)', description: 'Arena: campo aberto de juncos altos com neblina. A vista mais monumental do jogo. Ensina altura e voo longo.' },
  { label: 'design', title: 'Capítulo 5: O Cágado (O Que Dorme)', description: 'A arena é o próprio pântano: a ilha do primeiro acampamento era o casco dele. Cobra todas as ideias anteriores.' },
];

const DOING = [
  { label: 'tarefa', title: 'Jogar o slice de ponta a ponta e ajustar os números', description: 'Jogar com controle na mão do acampamento até a derrota do Sapo, anotar o tempo de cada zona no painel (meta: 15 a 20 minutos até a arena) e ajustar vãos, energia e dificuldade.' },
  { label: 'tarefa', title: 'Publicar a demo no itch.io', description: 'Textos (EN e PT-BR), controles, tags e gênero prontos em docs/itchio.md. Trailer e capturas em _cap/itch.\n\nTagline: "A tiny fly. A colossal swamp. Five sleeping giants."' },
];

const IDEAS = [
  { label: 'ideia', title: 'A morte reinicia a luta inteira ou guarda as fases já vencidas?', description: 'Pergunta em aberto do documento de design.' },
  { label: 'ideia', title: 'A mosca fala, pensa em texto ou fica totalmente muda?', description: 'Pergunta em aberto do documento de design.' },
  { label: 'ideia', title: 'Idioma: inglês (como o menu e a intro) com tradução para PT-BR?', description: 'Pergunta em aberto do documento de design.' },
];

const CHARACTERS = [
  {
    name: 'A Mosca', role: 'jogavel', stage: 'no_jogo', photo: '_cap/itch/1_fogueira.png', model: 'modelos/mosca.glb',
    description: 'Uma mosca minúscula de capa e cachecol, com uma adaga. Anda, corre, pula e voa com energia limitada, e saca a adaga para golpes encadeados (corte, estocada, corte). Não voa armada: decolando com a adaga na mão, ela a guarda no ar antes de abrir as asas.\n\nOutras moscas vieram antes, e os restos delas pelo caminho contam a história sem diálogo.',
    attributes: [
      ['Movimento', 'Andar, correr (Shift), pular, voar segurando Espaço. Soltar Espaço fecha as asas e ela cai mantendo o embalo.'],
      ['Combate', 'Adaga: golpes encadeados nos pontos fracos dos gigantes, corta fios de teia e talos, mata sanguessugas.'],
      ['Agarrar (F)', 'Agachada, mãos presas na superfície. O vento e o Sapo não a arrancam. Gasta energia.'],
      ['Mira travada (Tab)', 'Trava a câmera num ponto fraco ou na cabeça do gigante.'],
      ['Progressão', 'Sapo → Zumbido · Caramujo → mais energia · Carpa → golpe carregado · Garça → mais energia e voo mais rápido'],
      ['Geração do modelo', 'blender/mosca.py e blender/mosca_rig.py → modelos/mosca.glb'],
      ['Documentação', 'docs/mosca.md'],
    ],
  },
  {
    name: 'O Sapo (A Boca)', role: 'gigante', stage: 'no_jogo', photo: '_cap/pantano/sapo.png', model: 'modelos/pantano/sapo.glb',
    description: 'O primeiro gigante. Dorme no meio de um lago raso cheio de vitórias-régias, numa noite de chuva. A língua é o ataque principal: rápida e mortal, mas avisa antes (a garganta infla). Quando ela erra, fica presa na lama, e com a mosca em cima ele não consegue recolhê-la.',
    attributes: [
      ['Arena', 'Lago raso com vitórias-régias, à noite e com chuva'],
      ['Ideia que ensina', 'Desviar e pousar'],
      ['Ataques', 'Bote de língua, varrida rente ao chão, cuspe de muco grudento, pata que limpa o olho, ondas ao pular entre as régias'],
      ['Fraqueza', 'Os olhos, um por fase. Com a língua presa, a mosca corre por ela até a cabeça.'],
      ['Fases', '1: língua, varrida, cuspe e pata. 2: arremessa a mosca para uma régia e pula entre as folhas.'],
      ['Recompensa', 'Zumbido'],
      ['Peças do modelo', 'sapo, sapo_papo, sapo_lingua, sapo_lingua_ponta, sapo_muco, sapo_pata'],
    ],
  },
  {
    name: 'O Caramujo (A Concha)', role: 'gigante', stage: 'conceito',
    description: 'Lento e blindado. Fica escondido na concha e só sai quando a chuva aperta. Deixa trilhas de muco que prendem a mosca. O rastro dele já aparece depois do Sapo, sem mostrá-lo.',
    attributes: [
      ['Arena', 'Um tronco caído e podre, coberto de musgo, que sobe em espiral'],
      ['Ideia que ensina', 'Controlar a energia de voo'],
      ['Fraqueza', 'As antenas e o corpo mole. A mosca sobe pela espiral da concha pousando nas cristas.'],
      ['Fases', '1: atraí-lo para fora com o zumbido. 2: ele sobe o tronco e a mosca acompanha pelo ar.'],
      ['Recompensa', 'Mais energia de voo'],
    ],
  },
  {
    name: 'A Carpa (O Fundo)', role: 'gigante', stage: 'conceito',
    description: 'Fica embaixo d\'água, onde a mosca não alcança, e salta para engolir o que está no ar. As ondulações da chuva na água mostram onde ela vai sair.',
    attributes: [
      ['Arena', 'Água escura e funda, com galhos, folhas e lixo boiando'],
      ['Ideia que ensina', 'Ler o ambiente e acertar o tempo'],
      ['Fraqueza', 'Quando um salto erra, ela cai num banco de lama e se debate: janela para golpear as guelras.'],
      ['Fases', '1: saltos isolados. 2: quebra os galhos que boiam e o espaço para pousar diminui.'],
      ['Recompensa', 'Golpe carregado, que atravessa casca e escama'],
    ],
  },
  {
    name: 'A Garça (O Bico)', role: 'gigante', stage: 'conceito',
    description: 'As pernas são torres. O bico desce como uma lança na água e no ar, e ela voa de um ponto da arena para outro.',
    attributes: [
      ['Arena', 'Campo aberto de juncos altos, com neblina e o céu à vista'],
      ['Ideia que ensina', 'Altura e voo longo'],
      ['Fraqueza', 'Subir pelas pernas pousando nos joelhos e cortar as penas das asas. No chão, a nuca fica ao alcance.'],
      ['Fases', '1: subir pelas pernas. 2: persegui-la no voo. 3: a garça no chão.'],
      ['Recompensa', 'Mais energia de voo e voo mais rápido'],
    ],
  },
  {
    name: 'O Cágado (O Que Dorme)', role: 'gigante', stage: 'conceito',
    description: 'O último gigante. A grande ilha do primeiro acampamento era o casco dele. Quando acorda, o mundo inteiro se mexe. No final, o pântano volta a dormir e outra mosca, no começo, saca uma lâmina.',
    attributes: [
      ['Arena', 'O próprio pântano'],
      ['Ideia que cobra', 'Tudo junto: desviar, controlar a energia, acertar o tempo e voar longe'],
      ['Fraqueza', 'Pontos espalhados pelo casco, pelas patas e pelo pescoço'],
    ],
  },
  {
    name: 'A Aranha', role: 'ameaca', stage: 'no_jogo', photo: '_cap/pantano/aranha.png', model: 'modelos/pantano/aranha.glb',
    description: 'Dorme pendurada embaixo de uma folha seca enrolada no alto da taboa mais alta do Taboal. Tocar uma teia prende a mosca e a aranha desce. Não se combate: golpeia-se a teia com a adaga para se soltar e foge-se.',
    attributes: [
      ['Onde', '2. O Taboal da Aranha'],
      ['Comportamento', 'Acorda quando a teia é rasgada. No puzzle 1, cortar a moldura faz a teia murchar e o puzzle vira corrida.'],
      ['Contra ela', 'Fugir. Uma flecha (futuro arco) a faz recuar por alguns segundos.'],
      ['Modelo', 'Abdome com marca clara, 6 olhos vermelhos que brilham, 8 patas soltas'],
    ],
  },
  {
    name: 'O Peixe', role: 'ameaca', stage: 'no_jogo', photo: '_cap/pantano/peixe_boca.png', model: 'modelos/pantano/peixe_boca.glb',
    description: 'A sombra nada até uma folha, as ondulações avisam e ele a engole. No puzzle 2, a amora cortada faz ele subir, e as costas dele viram ponte por alguns segundos. Prepara a Carpa, mais adiante no jogo.',
    attributes: [
      ['Onde', '4. O Remanso'],
      ['Puzzle 2', 'Cortar o cabo da amora com a adaga, pular nas costas do peixe e voar os ~32 m restantes'],
      ['Modelos', 'peixe_boca, peixe_costas, peixe_sombra'],
    ],
  },
  {
    name: 'A Libélula', role: 'ameaca', stage: 'no_jogo', photo: '_cap/pantano/libelula.png', model: 'modelos/pantano/libelula.glb',
    description: 'Patrulha a travessia e mergulha em quem voa. Não patrulha o poço do Remanso, para não somar pressão demais ali.',
    attributes: [
      ['Onde', 'Travessia'],
      ['Contra ela', 'Uma flecha (futuro arco) a desvia e chama a atenção dela para outro lado.'],
      ['Modelo', 'Corpo verde-azulado, 4 asas transparentes e abdome com peças soltas'],
    ],
  },
  {
    name: 'Sanguessugas', role: 'inimigo', stage: 'no_jogo', photo: '_cap/pantano/sanguessuga.png', model: 'modelos/pantano/sanguessuga.glb',
    description: 'Poucos inimigos pequenos nas travessias. Grudam e drenam energia de voo. Não são o foco: dão ritmo e uso à adaga.',
    attributes: [
      ['Onde', 'Charco e folhas boiando'],
      ['Contra elas', 'A adaga mata'],
    ],
  },
  {
    name: 'Formigas', role: 'npc', stage: 'no_jogo', photo: '_cap/pantano/formiga.png', model: 'modelos/pantano/formiga.glb',
    description: 'Usam as raízes deitadas do salgueiro como estrada, do tronco até o formigueiro do outro lado, carregando pedaços de folha. Por isso a fila cruza o caminho ali.',
    attributes: [
      ['Onde', '1. O Pé da Árvore'],
      ['Animação', 'Fila com colisão entre elas'],
    ],
  },
  {
    name: 'As outras moscas', role: 'npc', stage: 'no_jogo', photo: '_cap/estudio/m_restos.png', model: 'modelos/pantano/resto_casulo.glb',
    description: 'Moscas que tentaram antes. Asas presas na lama, adagas quebradas, acampamentos abandonados. Os restos guardam uma linha de texto e às vezes um fragmento de asa (três aumentam a energia máxima).',
    attributes: [
      ['Pé da Árvore', '"Segui a água. Ela sempre desce para o lago, e o lago é dele."'],
      ['Taboal', '"Cortei o fio do pé primeiro. A taboa escorregou de lado e a lama levou."'],
      ['Remanso', '"Ele espera embaixo da amoreira. Sobe quando algo cai na água."'],
      ['Depois do Sapo', '"Passei pelo Sapo. Achei que o pior tinha ficado no lago. Aí vi o rastro."'],
      ['Modelos', 'resto_casulo, resto_cabeca, resto_capa'],
    ],
  },
];

// Mural: notas e imagens posicionadas em faixas.
const BOARD = [
  { type: 'image', file: 'thegreatswamplogo.jpg', x: 40, y: 40, w: 420 },
  { type: 'note', color: 'yellow', x: 500, y: 40, w: 300, text: 'A tiny fly. A colossal swamp. Five sleeping giants.\n\n"Before you, there were many. After you, there will be others."' },
  { type: 'note', color: 'purple', x: 500, y: 250, w: 300, text: 'Referências de sensação\n\n• Shadow of the Colossus: gigantes como quebra-cabeças vivos, solidão, silêncio entre as lutas\n• Hellblade: caminho estreito com vistas grandes, atmosfera pesada' },
  { type: 'note', color: 'green', x: 840, y: 40, w: 320, text: 'Pilares\n\n1. Escala\n2. O voo é a arma\n3. Silêncio e peso\n4. Um caminho que guia sem parecer corredor\n5. Um ciclo' },
  { type: 'note', color: 'blue', x: 1200, y: 40, w: 320, text: 'Estilo de arte\n\nLow-poly toon, sem texturas: a cor está nos materiais e nos shaders. Modelos gerados por script no Blender, rig e animações assadas, exportados em .glb.' },
  { type: 'image', file: '_cap/itch/1_fogueira.png', x: 40, y: 520, w: 360, text: 'O acampamento' },
  { type: 'image', file: '_cap/itch/2_ultima_fogueira.png', x: 420, y: 520, w: 360, text: 'A última fogueira' },
  { type: 'image', file: '_cap/itch/3_subida.png', x: 800, y: 520, w: 360, text: 'A subida do pedregulho' },
  { type: 'image', file: '_cap/itch/4_relampago.png', x: 1180, y: 520, w: 360, text: 'Relâmpago' },
  { type: 'image', file: '_cap/itch/5_arena.png', x: 1560, y: 520, w: 360, text: 'Arena do Sapo' },
  { type: 'note', color: 'orange', x: 40, y: 820, w: 300, text: 'A jornada até o Sapo (15–20 min)\n\n0. O acampamento\n1. O Pé da Árvore\n2. O Taboal da Aranha\n3. O Pedregulho: a Vista\n4. O Remanso\n5. O Gargalo\n6. A Última Fogueira\nArena: o lago das vitórias-régias' },
  { type: 'image', file: '_cap/pantano/04_teias.png', x: 380, y: 820, w: 300, text: 'Taboal: as teias' },
  { type: 'image', file: '_cap/pantano/38_lajes.png', x: 700, y: 820, w: 300, text: 'Pedregulho: as lajes' },
  { type: 'image', file: '_cap/pantano/09_mirante.png', x: 1020, y: 820, w: 300, text: 'Do mirante, o Sapo dorme' },
  { type: 'image', file: '_cap/pantano/10_remanso.png', x: 1340, y: 820, w: 300, text: 'O Remanso' },
  { type: 'image', file: '_cap/pantano/70_reflexao.png', x: 1660, y: 820, w: 300, text: 'Depois do Sapo' },
  { type: 'image', file: '_cap/estudio/m_libelula.png', x: 380, y: 1090, w: 620, text: 'Estúdio de criaturas: libélula' },
  { type: 'image', file: '_cap/estudio/m_aranha_fio.png', x: 1020, y: 1090, w: 620, text: 'Estúdio de criaturas: aranha no fio' },
  { type: 'image', file: '_cap/estudio/m_formiga.png', x: 380, y: 1260, w: 620, text: 'Estúdio de criaturas: formiga' },
];

// --- Importação --------------------------------------------------------

console.log(`Importando "${projectName}" de ${ROOT}`);
const commits = gitLog();

db.exec('BEGIN');
try {
  const first = commits[0]?.date ? sqlDate(commits[0].date) : null;
  let gameId;
  if (existing) {
    gameId = existing.id;
    run("UPDATE games SET description = ?, genre = ?, created_at = COALESCE(?, created_at), updated_at = datetime('now') WHERE id = ?",
      existing.description || PITCH, existing.genre || 'Ação e aventura 3D · fantasia sombria', first, gameId);
    console.log(`Preenchendo o jogo existente (id ${gameId}), mantendo nome, ícone, gênero e etapa.`);
  } else {
    gameId = run(
      "INSERT INTO games (name, genre, description, status, icon, created_at, updated_at) VALUES (?, ?, ?, 'producao', '🪰', COALESCE(?, datetime('now')), datetime('now'))",
      projectName, 'Ação e aventura 3D · fantasia sombria', PITCH, first,
    ).lastInsertRowid;
  }

  // Kanban: reaproveita colunas com o mesmo nome e cria as que faltam.
  const colId = {};
  ['Ideias', 'A fazer', 'Fazendo', 'Feito'].forEach((t, i) => {
    colId[t] = one('SELECT id FROM columns WHERE game_id = ? AND title = ?', gameId, t)?.id
      ?? run('INSERT INTO columns (game_id, title, position) VALUES (?, ?, ?)', gameId, t, i).lastInsertRowid;
  });
  const addCard = (col, c, i, date = null) => run(
    "INSERT INTO cards (game_id, column_id, title, description, label, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')), COALESCE(?, datetime('now')))",
    gameId, colId[col], c.title, c.description, c.label, i, date, date,
  );
  IDEAS.forEach((c, i) => addCard('Ideias', c, i));
  TODO.forEach((c, i) => addCard('A fazer', c, i));
  DOING.forEach((c, i) => addCard('Fazendo', c, i));
  // Feito: cada commit do projeto, do mais novo para o mais antigo.
  [...commits].reverse().forEach((c, i) => addCard('Feito', { title: c.subject, description: c.body, label: labelFor(c.subject) }, i, sqlDate(c.date)));

  // Personagens
  CHARACTERS.forEach((c, i) => {
    run(
      'INSERT INTO characters (game_id, name, role, stage, description, attributes, photo, model, model_name, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      gameId, c.name, c.role, c.stage, c.description,
      JSON.stringify(c.attributes.map(([key, value]) => ({ key, value }))),
      c.photo ? copy(c.photo) : null,
      c.model ? copy(c.model) : null,
      c.model ? path.basename(c.model) : '',
      i,
    );
  });

  // Mural
  let z = 0;
  let cover = null;
  for (const it of BOARD) {
    z += 1;
    if (it.type === 'note') {
      run("INSERT INTO board_items (game_id, type, x, y, w, z, text, color) VALUES (?, 'note', ?, ?, ?, ?, ?, ?)", gameId, it.x, it.y, it.w, z, it.text, it.color);
      continue;
    }
    const file = copy(it.file);
    if (!file) continue;
    run("INSERT INTO board_items (game_id, type, x, y, w, z, text, filename) VALUES (?, 'image', ?, ?, ?, ?, ?, ?)", gameId, it.x, it.y, it.w, z, it.text || '', file);
    if (it.file === 'thegreatswamplogo.jpg') cover = file;
  }
  if (cover) run('UPDATE games SET cover = COALESCE(cover, ?) WHERE id = ?', cover, gameId);

  // Diário: um registro por commit, na data do commit.
  commits.forEach((c) => {
    run('INSERT INTO notes (game_id, body, created_at) VALUES (?, ?, ?)', gameId, c.body ? `${c.subject}\n\n${c.body}` : c.subject, sqlDate(c.date));
  });
  run('INSERT INTO notes (game_id, body) VALUES (?, ?)', gameId, `Projeto importado no GameDev+ a partir de ${ROOT.replace(/\\/g, '/')}.`);

  db.exec('COMMIT');
  const count = (t) => one(`SELECT COUNT(*) AS n FROM ${t} WHERE game_id = ?`, gameId).n;
  console.log(`Pronto: jogo ${gameId} · ${count('cards')} cards · ${count('characters')} personagens · ${count('board_items')} itens no mural · ${count('notes')} entradas no diário · ${copied.size} arquivos copiados`);
} catch (err) {
  db.exec('ROLLBACK');
  copied.forEach((f) => fs.rmSync(path.join(UPLOAD_DIR, f), { force: true }));
  console.error('Falhou, nada foi importado:', err.message);
  process.exit(1);
}
