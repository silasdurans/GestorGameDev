# GameDev+

Plataforma interna e simples para acompanhar o desenvolvimento dos jogos, com visual inspirado no Notion (tema claro, escuro ou do sistema).

- **Início**: galeria com os jogos como pastas (capa, ícone, etapa, gênero). Filtro por etapa e busca. A sidebar lista todos os jogos.
- **Dentro de cada jogo**, como uma página do Notion: ícone (seletor com todos os emojis e busca em português), capa (envie uma imagem ou use uma do mural), título e propriedades (etapa, gênero, links), com cinco visões:
  - **Kanban** (estilo Trello): colunas editáveis (renomear, criar, excluir, arrastar), cards arrastáveis entre colunas, com etiqueta (ideia, tarefa, bug, arte, áudio, design), descrição e comentários.
  - **Mural** (estilo Milanote): canvas livre com notas coloridas e imagens de referência. Clique duplo cria uma nota, Ctrl+V cola imagens ou texto, arraste arquivos para soltar. É um mapa dinâmico, sem barras de rolagem: a roda do mouse dá zoom (10% a 300%) no ponto do cursor, segurar o botão direito (ou o do meio) e arrastar move o mapa, clicar na porcentagem enquadra tudo e o botão ⛶ (ou a tecla F) deixa o mural em tela cheia (Esc sai). Arraste os itens para mover, puxe o canto para redimensionar. Qualquer imagem pode virar a capa do jogo.
  - **Personagens**: ficha de cada personagem com foto, modelo 3D (.glb, .gltf, .fbx, .obj, .blend…), papel (jogável, gigante, ameaça, inimigo, NPC), etapa da arte (conceito → no jogo), descrição e atributos livres. Modelos .glb e .gltf aparecem em 3D, giráveis, direto na ficha.
  - **Bloco de notas**: ideias avulsas para lembrar depois. Escreva e aperte Enter; clique para editar; pelo menu, a ideia vira um card na primeira coluna do kanban.
  - **Visão geral**: resumo, pitch e diário de desenvolvimento.
- **Links do jogo** (itch.io, GitHub, Steam, Drive, trailer…): aparecem como chips no topo da página e abrem em nova aba.
- **Excluir e outras opções**: clique direito (ou o botão ⋯ que aparece ao passar o mouse) em jogos, cards, colunas, itens do mural, personagens, comentários e entradas do diário. Toda exclusão pede confirmação, e os arquivos que ficam sem uso são apagados do disco.

## Importando um projeto Godot: The Great Swamp

```bash
npm run importar:great-swamp
```

Lê `C:/Users/Silas Durans/Documents/Godot/Games/TheGreatSwamp` (ou o caminho passado como argumento) e monta o jogo no GameDev+: pitch a partir dos docs de design, kanban com as etapas já feitas (do histórico do git) e as pendências, personagens com foto e `.glb`, mural com logo e capturas, e o diário com um registro por commit.

Se o jogo já existe vazio (criado pela interface), ele é preenchido mantendo nome, ícone, gênero e etapa. Se já tem conteúdo, o script para. Use `-- --substituir` para apagar e importar de novo.

## Rodando

Requer Node.js 22.5+ (usa o SQLite embutido do Node, sem dependência nativa).

```bash
npm install
npm start
```

Abra http://localhost:3000. Use `npm run dev` para reiniciar automaticamente ao editar o servidor.

## Dados

Tudo fica em `data/` (ignorado pelo git):

- `data/gestor.db`: banco SQLite
- `data/uploads/`: imagens do mural, fotos e modelos 3D dos personagens

Para backup, basta copiar a pasta `data/`. Variáveis opcionais:

| Variável   | Padrão      | Uso                                                           |
|------------|-------------|---------------------------------------------------------------|
| `PORT`     | `3000`      | Porta do servidor                                             |
| `HOST`     | `127.0.0.1` | Use `0.0.0.0` para acessar de outros PCs da rede (sem login!) |
| `DATA_DIR` | `./data`    | Onde ficam banco e imagens                                    |

## Estrutura

```
server.js      API REST (Express) + upload (Multer)
db.js          Schema SQLite
ferramentas/   Importador do The Great Swamp
public/        Frontend em HTML/CSS/JS puro (sem build)
```
