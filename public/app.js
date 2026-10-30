'use strict';

const STATUS = {
  ideia: 'Ideia',
  pre_producao: 'Pré-produção',
  producao: 'Produção',
  polimento: 'Polimento',
  lancado: 'Lançado',
  pausado: 'Pausado',
};
const LABELS = { '': 'Sem etiqueta', ideia: 'Ideia', tarefa: 'Tarefa', bug: 'Bug', arte: 'Arte', audio: 'Áudio', design: 'Design' };
const ROLES = { '': 'Sem papel', jogavel: 'Jogável', gigante: 'Gigante', ameaca: 'Ameaça', inimigo: 'Inimigo', npc: 'NPC' };
const STAGES = { conceito: 'Conceito', modelado: 'Modelado', rigado: 'Rigado', animado: 'Animado', no_jogo: 'No jogo' };
const NOTE_COLORS = ['default', 'gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'];
const EMOJIS = '🎮 🕹️ 👾 🎲 🃏 ♟️ 🧩 🗡️ 🛡️ 🏹 🔮 🧙 🐉 👻 💀 🤖 🚀 🛸 🌌 🪐 🏎️ ⚽ 🏰 🌲 🌊 🔥 ⚡ ❄️ 🌙 ☀️ 🍄 🐱 🦊 🐸 🐙 🪰 🕷️ 💎 🗺️ 🧪 🎵 🎨 💡 📦 ⭐ ❤️ 🏝️ 🦖'.split(' ');
const VIEWS = { kanban: '▦ Kanban', mural: '◫ Mural', personagens: '♟ Personagens', notas: '✎ Bloco de notas', geral: '≡ Visão geral' };
const VIEWABLE_MODELS = /\.(glb|gltf)$/i;

const app = document.getElementById('app');
const layer = document.getElementById('layer');
const ui = { statusFilter: '', search: '', cams: {} };
let games = [];

// --- Utilidades --------------------------------------------------------

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function html(markup) {
  const t = document.createElement('template');
  t.innerHTML = markup.trim();
  return t.content.firstElementChild;
}

async function api(method, url, body) {
  const opts = { method, headers: {} };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
  return data;
}

async function attempt(fn) {
  try {
    return await fn();
  } catch (err) {
    toast(err.message);
    return undefined;
  }
}

// SQLite grava em UTC sem fuso; marcamos como UTC para converter ao horário local.
const parseDate = (s) => new Date(s.replace(' ', 'T') + 'Z');
const fmtDate = (s) => parseDate(s).toLocaleString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
function timeAgo(s) {
  const sec = (Date.now() - parseDate(s)) / 1000;
  if (sec < 60) return 'agora';
  if (sec < 3600) return `há ${Math.floor(sec / 60)} min`;
  if (sec < 86400) return `há ${Math.floor(sec / 3600)} h`;
  if (sec < 86400 * 30) return `há ${Math.floor(sec / 86400)} d`;
  return parseDate(s).toLocaleDateString('pt-BR');
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2200);
}

function autosize(el) {
  const fit = () => {
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  };
  el.addEventListener('input', fit);
  requestAnimationFrame(fit);
}

const statusTag = (s) => `<span class="tag dot s-${s}">${STATUS[s]}</span>`;
const labelTag = (l) => (l ? `<span class="tag label-${l}">${LABELS[l]}</span>` : '');
const roleTag = (r) => (r ? `<span class="tag role-${r}">${ROLES[r]}</span>` : '');
const stageTag = (s) => `<span class="tag dot stage-${s}">${STAGES[s]}</span>`;
const isTyping = () => document.activeElement?.matches('input, textarea, [contenteditable]:not([contenteditable=false])');
const empty = '<span class="faint">Vazio</span>';

// Texto editável inline que salva ao sair (Enter confirma, Esc cancela).
function inlineEdit(el, onSave, { multiline = false } = {}) {
  el.contentEditable = 'plaintext-only';
  el.spellcheck = false;
  if (el.dataset.inline) return;
  el.dataset.inline = '1';
  let original = el.textContent;
  el.addEventListener('focus', () => (original = el.textContent));
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (!multiline || e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      el.blur();
    } else if (e.key === 'Escape') {
      el.textContent = original;
      el.blur();
    }
  });
  el.addEventListener('blur', () => {
    const value = el.innerText.trim();
    if (value !== original.trim()) onSave(value);
  });
}

function pickFile(accept, multiple = false) {
  return new Promise((resolve) => {
    const input = html(`<input type="file" accept="${accept}" ${multiple ? 'multiple' : ''} hidden>`);
    input.addEventListener('change', () => resolve([...input.files]));
    document.body.append(input);
    input.click();
    setTimeout(() => input.remove(), 0);
  });
}

// --- Tema --------------------------------------------------------------

const THEMES = { system: '◐ Tema do sistema', light: '☀ Tema claro', dark: '☾ Tema escuro' };
function currentTheme() {
  try { return localStorage.getItem('theme') || 'system'; } catch { return 'system'; }
}
function applyTheme(t) {
  if (t === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  try { localStorage.setItem('theme', t); } catch {}
  $('#theme-btn').innerHTML = `<span class="label">${THEMES[t]}</span>`;
}
$('#theme-btn').addEventListener('click', () => {
  const order = Object.keys(THEMES);
  applyTheme(order[(order.indexOf(currentTheme()) + 1) % order.length]);
});
applyTheme(currentTheme());

// --- Menus, confirmação e modais ---------------------------------------

let openMenuEl = null;
function closeMenu() {
  openMenuEl?.remove();
  openMenuEl = null;
}

// Abre um menu ancorado num elemento ou na posição do mouse (evento de clique direito).
// items: [{ label (html), onClick, danger, checked }] | 'sep'
function menu(anchor, items, { head, content } = {}) {
  closeMenu();
  const m = html('<div class="menu"></div>');
  if (head) m.append(html(`<div class="menu-head">${esc(head)}</div>`));
  if (content) m.append(content);
  for (const it of items) {
    if (it === 'sep') {
      m.append(html('<div class="menu-sep"></div>'));
      continue;
    }
    const b = html(`<button class="menu-item ${it.danger ? 'danger' : ''}">${it.label}${it.checked ? '<span class="check">✓</span>' : ''}</button>`);
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      closeMenu();
      it.onClick();
    });
    m.append(b);
  }
  document.body.append(m);
  const r = anchor instanceof Element
    ? anchor.getBoundingClientRect()
    : { left: anchor.clientX, right: anchor.clientX, top: anchor.clientY, bottom: anchor.clientY };
  const left = Math.min(r.left, innerWidth - m.offsetWidth - 8);
  const top = r.bottom + m.offsetHeight + 4 > innerHeight ? r.top - m.offsetHeight - 4 : r.bottom + 4;
  m.style.left = `${Math.max(8, left)}px`;
  m.style.top = `${Math.max(8, top)}px`;
  openMenuEl = m;
  return m;
}
document.addEventListener('pointerdown', (e) => {
  if (openMenuEl && !openMenuEl.contains(e.target)) closeMenu();
}, true);

// Liga clique direito e um botão "⋯" ao mesmo menu.
function withMenu(el, buildItems, button) {
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    menu(e, buildItems());
  });
  button?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    menu(button, buildItems());
  });
}

// Seletor com todos os emojis e busca em português (emoji-picker-element, carregado sob demanda).
// Sem internet, cai na grade curta de EMOJIS.
const EMOJI_PICKER = 'https://cdn.jsdelivr.net/npm/emoji-picker-element@1.26.3';
const EMOJI_DATA = 'https://cdn.jsdelivr.net/npm/emoji-picker-element-data@1.7.2/pt/cldr/data.json';
let emojiPickerModules = null;
const loadEmojiPicker = () => (emojiPickerModules ??= Promise.all([
  import(`${EMOJI_PICKER}/index.js`),
  import(`${EMOJI_PICKER}/i18n/pt_BR.js`),
]).catch((err) => {
  emojiPickerModules = null;
  throw err;
}));

async function emojiMenu(anchor, onPick) {
  const pick = (em) => {
    closeMenu();
    onPick(em);
  };
  try {
    const [{ Picker }, { default: i18n }] = await loadEmojiPicker();
    const picker = new Picker({ locale: 'pt', dataSource: EMOJI_DATA, i18n });
    const dark = document.documentElement.dataset.theme === 'dark'
      || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
    picker.classList.add(dark ? 'dark' : 'light');
    picker.addEventListener('emoji-click', (e) => pick(e.detail.unicode));
    menu(anchor, [], { content: picker }).classList.add('emoji-menu');
    // Já abre com o cursor na busca.
    requestAnimationFrame(() => picker.shadowRoot?.querySelector('input')?.focus());
  } catch {
    const grid = html('<div class="emoji-grid"></div>');
    EMOJIS.forEach((em) => {
      const b = html(`<button>${em}</button>`);
      b.addEventListener('click', () => pick(em));
      grid.append(b);
    });
    menu(anchor, [], { head: 'Ícone', content: grid });
  }
}

function openModal(node, onClose) {
  const back = html('<div class="backdrop"></div>');
  back.append(node);
  layer.append(back);
  const close = () => {
    if (!back.isConnected) return;
    // Garante que campos em edição salvem antes de fechar.
    if (back.contains(document.activeElement)) document.activeElement.blur();
    back.remove();
    document.removeEventListener('keydown', onKey);
    onClose?.();
  };
  const onKey = (e) => {
    if (e.key === 'Escape' && !openMenuEl && !isTyping() && layer.lastElementChild === back) close();
  };
  back.addEventListener('pointerdown', (e) => {
    if (e.target === back) close();
  });
  document.addEventListener('keydown', onKey);
  return close;
}

function confirmDialog(message, { ok = 'Excluir', detail = 'Isso não pode ser desfeito.' } = {}) {
  return new Promise((resolve) => {
    const node = html(`
      <div class="dialog confirm">
        <h2>${esc(message)}</h2>
        <p class="muted" style="margin:0">${esc(detail)}</p>
        <div class="dialog-actions">
          <button class="btn" data-v="0">Cancelar</button>
          <button class="btn danger-fill" data-v="1">${esc(ok)}</button>
        </div>
      </div>`);
    let answer = false;
    const close = openModal(node, () => resolve(answer));
    $$('button', node).forEach((b) => b.addEventListener('click', () => {
      answer = b.dataset.v === '1';
      close();
    }));
    $('[data-v="1"]', node).focus();
  });
}

function lightbox(src) {
  const lb = $('#lightbox');
  $('img', lb).src = src;
  lb.hidden = false;
}
$('#lightbox').addEventListener('click', () => ($('#lightbox').hidden = true));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    $('#lightbox').hidden = true;
    closeMenu();
  }
});

// --- Ações de jogo (usadas na sidebar, no início e na página) ----------

async function deleteGame(g) {
  if (!(await confirmDialog(`Excluir "${g.name}"?`, { detail: 'O kanban, o mural, os personagens e o diário deste jogo serão apagados. Isso não pode ser desfeito.' }))) return;
  if (!(await attempt(() => api('DELETE', `/api/games/${g.id}`)))) return;
  toast(`"${g.name}" excluído`);
  const current = currentGameId();
  if (current === g.id) location.hash = '#/';
  else if (current === null) renderHome();
  else {
    await loadGames();
    renderSidebar(current);
  }
}

const gameMenuItems = (g) => [
  { label: '↗ Abrir', onClick: () => (location.hash = `#/jogo/${g.id}`) },
  ...Object.entries(VIEWS).filter(([k]) => k !== 'kanban').map(([k, v]) => ({
    label: `&nbsp;&nbsp;&nbsp;&nbsp;${v}`, onClick: () => (location.hash = `#/jogo/${g.id}/${k}`),
  })),
  'sep',
  { label: '🗑 Excluir jogo', danger: true, onClick: () => deleteGame(g) },
];

const linkHost = (url) => {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
};
const LINK_ICONS = [
  [/itch\.io$/, '🕹️'], [/github\.com$|gitlab\.com$/, '🐙'], [/steampowered\.com$|steamcommunity\.com$/, '🎮'],
  [/youtube\.com$|youtu\.be$|vimeo\.com$/, '▶️'], [/drive\.google\.com$|docs\.google\.com$|dropbox\.com$/, '📁'],
  [/figma\.com$|miro\.com$|milanote\.com$/, '🎨'], [/notion\.so$|notion\.site$/, '📝'], [/discord\.(gg|com)$/, '💬'],
  [/trello\.com$/, '▦'], [/sketchfab\.com$/, '◆'],
];
const linkIcon = (url) => LINK_ICONS.find(([re]) => re.test(linkHost(url)))?.[1] || '🔗';

const currentGameId = () => Number(location.hash.match(/^#\/jogo\/(\d+)/)?.[1]) || null;

// --- Sidebar -----------------------------------------------------------

async function loadGames() {
  games = (await attempt(() => api('GET', '/api/games'))) || games;
  return games;
}

function renderSidebar(activeId) {
  const list = $('#side-games');
  list.innerHTML = games.length
    ? games.map((g) => `
        <a class="side-link ${g.id === activeId ? 'active' : ''}" href="#/jogo/${g.id}" data-id="${g.id}">
          <span class="side-icon">${esc(g.icon)}</span><span class="label">${esc(g.name)}</span>
          <button class="icon-btn side-more" title="Opções" aria-label="Opções">⋯</button>
        </a>`).join('')
    : '<div class="side-empty">Nenhum jogo ainda</div>';
  $$('.side-link[data-id]', list).forEach((a) => {
    const g = games.find((x) => x.id === Number(a.dataset.id));
    withMenu(a, () => gameMenuItems(g), $('.side-more', a));
  });
  $('[data-nav=home]').classList.toggle('active', activeId === null);
}

$('#side-new').addEventListener('click', newGameDialog);
$('#menu-btn').addEventListener('click', () => {
  $('#sidebar').classList.add('open');
  $('#scrim').classList.add('open');
});
function closeSidebar() {
  $('#sidebar').classList.remove('open');
  $('#scrim').classList.remove('open');
}
$('#scrim').addEventListener('click', closeSidebar);

function setCrumbs(parts) {
  $('#crumbs').innerHTML = parts.map((p) => `<a href="${p.href}">${p.label}</a>`).join('<span class="sep">/</span>');
}

// --- Router ------------------------------------------------------------

function route() {
  setMuralFull(false);
  closeMenu();
  closeSidebar();
  layer.innerHTML = '';
  $('#top-actions').innerHTML = '';
  const m = location.hash.match(/^#\/jogo\/(\d+)(?:\/(\w+))?/);
  if (m) renderGame(Number(m[1]), VIEWS[m[2]] ? m[2] : 'kanban');
  else renderHome();
}
window.addEventListener('hashchange', route);

// --- Início: galeria de pastas -----------------------------------------

async function renderHome() {
  await loadGames();
  renderSidebar(null);
  setCrumbs([{ href: '#/', label: 'Início' }]);
  document.title = 'GameDev+';

  app.innerHTML = `
    <div class="page wide">
      <div class="page-title">Jogos</div>
      <div class="page-sub">Todos os projetos do estúdio. Abra uma pasta para ver o kanban, o mural, os personagens e o diário. Clique direito (ou ⋯) para mais opções.</div>
      <div class="toolbar">
        <button class="btn" id="filter-btn">${ui.statusFilter ? `Etapa: ${STATUS[ui.statusFilter]}` : 'Etapa: todas'} ▾</button>
        <span class="spacer"></span>
        <input class="input search" id="search" type="search" placeholder="Buscar…" value="${esc(ui.search)}">
        <button class="btn primary" id="new-btn">Novo</button>
      </div>
      <div class="gallery" id="gallery"></div>
    </div>`;

  const draw = () => {
    const q = ui.search.toLowerCase();
    const list = games.filter((g) =>
      (!ui.statusFilter || g.status === ui.statusFilter) &&
      (!q || g.name.toLowerCase().includes(q) || g.genre.toLowerCase().includes(q)));
    $('#gallery').innerHTML = list.map(folderHtml).join('') + '<button class="folder new" id="new-folder">+ Novo jogo</button>';
    $('#new-folder').addEventListener('click', newGameDialog);
    $$('#gallery .folder[data-id]').forEach((f) => {
      const g = games.find((x) => x.id === Number(f.dataset.id));
      withMenu(f, () => gameMenuItems(g), $('.more-btn', f));
    });
  };
  draw();

  $('#search').addEventListener('input', (e) => {
    ui.search = e.target.value;
    draw();
  });
  $('#new-btn').addEventListener('click', newGameDialog);
  $('#filter-btn').addEventListener('click', (e) => {
    menu(e.currentTarget, [
      { label: 'Todas as etapas', checked: !ui.statusFilter, onClick: () => { ui.statusFilter = ''; renderHome(); } },
      'sep',
      ...Object.keys(STATUS).map((s) => ({
        label: statusTag(s), checked: ui.statusFilter === s,
        onClick: () => { ui.statusFilter = s; renderHome(); },
      })),
    ]);
  });
}

function folderHtml(g) {
  const imgs = g.cover ? [g.cover, ...g.thumbs.filter((t) => t !== g.cover)] : g.thumbs;
  let cover;
  if (imgs.length >= 3) cover = `<div class="folder-cover mosaic">${imgs.slice(0, 3).map((f) => `<img src="/uploads/${esc(f)}" alt="" loading="lazy">`).join('')}</div>`;
  else if (imgs.length) cover = `<div class="folder-cover"><img src="/uploads/${esc(imgs[0])}" alt="" loading="lazy"></div>`;
  else cover = `<div class="folder-cover"><span class="big-icon">${esc(g.icon)}</span></div>`;
  return `
    <a class="folder" href="#/jogo/${g.id}" data-id="${g.id}">
      ${cover}
      <button class="icon-btn more-btn" title="Opções" aria-label="Opções">⋯</button>
      <div class="folder-body">
        <div class="folder-name"><span>${esc(g.icon)}</span><span>${esc(g.name)}</span></div>
        <div class="folder-meta">${statusTag(g.status)}${g.genre ? `<span>${esc(g.genre)}</span>` : ''}</div>
        <div class="folder-meta faint">
          <span>${g.card_count} cards</span>·<span>${g.character_count} personagens</span>·<span>${timeAgo(g.updated_at)}</span>
        </div>
      </div>
    </a>`;
}

function newGameDialog() {
  let icon = '🎮';
  const node = html(`
    <form class="dialog">
      <h2>Novo jogo</h2>
      <div style="display:flex;gap:8px;align-items:flex-end">
        <button type="button" class="btn outline" id="ng-icon" style="height:32px;font-size:18px">${icon}</button>
        <label style="flex:1">Nome<input class="input" name="name" required maxlength="120" autocomplete="off"></label>
      </div>
      <label>Gênero<input class="input" name="genre" placeholder="roguelike, puzzle, plataforma…" maxlength="80"></label>
      <label>Etapa<select class="input" name="status">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <div class="dialog-actions">
        <button type="button" class="btn" id="ng-cancel">Cancelar</button>
        <button class="btn primary">Criar</button>
      </div>
    </form>`);
  const close = openModal(node);
  $('[name=name]', node).focus();
  $('#ng-cancel', node).addEventListener('click', close);
  $('#ng-icon', node).addEventListener('click', (e) => emojiMenu(e.currentTarget, (em) => {
    icon = em;
    $('#ng-icon', node).textContent = em;
  }));
  node.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = { ...Object.fromEntries(new FormData(node)), icon };
    const g = await attempt(() => api('POST', '/api/games', data));
    if (!g) return;
    close();
    location.hash = `#/jogo/${g.id}`;
  });
}

// --- Página do jogo ----------------------------------------------------

async function renderGame(id, view) {
  const g = await attempt(() => api('GET', `/api/games/${id}`));
  await loadGames();
  renderSidebar(id);
  if (!g) {
    setCrumbs([{ href: '#/', label: 'Início' }]);
    app.innerHTML = '<div class="page"><p class="empty">Jogo não encontrado.</p></div>';
    return;
  }
  document.title = `${g.name} · GameDev+`;
  const crumbs = () => setCrumbs([{ href: '#/', label: 'Início' }, { href: `#/jogo/${g.id}`, label: `${esc(g.icon)} ${esc(g.name)}` }]);
  crumbs();

  const top = html('<button class="icon-btn" title="Opções do jogo" aria-label="Opções do jogo">⋯</button>');
  $('#top-actions').replaceChildren(top);
  top.addEventListener('click', () => menu(top, [
    { label: '☺ Trocar ícone', onClick: () => emojiMenu(top, (em) => save({ icon: em }).then(() => ($('#g-icon').textContent = em))) },
    { label: g.cover ? '🖼 Trocar capa' : '🖼 Adicionar capa', onClick: uploadCover },
    ...(g.cover ? [{ label: '✕ Remover capa', onClick: () => save({ cover: null }).then(() => renderGame(id, view)) }] : []),
    { label: '🔗 Adicionar link', onClick: () => editLink(null, $('#g-links .link-add')) },
    'sep',
    { label: '🗑 Excluir jogo', danger: true, onClick: () => deleteGame(g) },
  ]));

  const save = async (patch) => {
    const updated = await attempt(() => api('PATCH', `/api/games/${g.id}`, patch));
    if (updated) Object.assign(g, updated);
    await loadGames();
    renderSidebar(g.id);
    crumbs();
    return updated;
  };

  async function uploadCover() {
    const [file] = await pickFile('image/*');
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    if (await attempt(() => api('POST', `/api/games/${g.id}/cover`, fd))) renderGame(id, view);
  }

  app.innerHTML = `
    ${g.cover ? `<div class="cover" style="background-image:url('/uploads/${esc(g.cover)}')">
      <div class="cover-actions"><button class="btn" id="change-cover">Trocar capa</button><button class="btn" id="rm-cover">Remover capa</button></div></div>` : ''}
    <div class="game-head ${g.cover ? 'has-cover' : ''}">
      ${g.cover ? '' : '<div class="head-actions"><button class="btn" id="add-cover">🖼 Adicionar capa</button></div>'}
      <button class="page-icon" id="g-icon" title="Trocar ícone">${esc(g.icon)}</button>
      <div class="game-title" id="g-name">${esc(g.name)}</div>
      <div class="props">
        <div class="prop"><div class="prop-name">◉ Etapa</div><div class="prop-value" id="g-status">${statusTag(g.status)}</div></div>
        <div class="prop"><div class="prop-name">≡ Gênero</div><div class="prop-value"><input class="bare" id="g-genre" value="${esc(g.genre)}" placeholder="Vazio" maxlength="80"></div></div>
        <div class="prop"><div class="prop-name">🔗 Links</div><div class="prop-value static links" id="g-links"></div></div>
        <div class="prop"><div class="prop-name">◷ Atualizado</div><div class="prop-value static">${fmtDate(g.updated_at)}</div></div>
      </div>
      <div class="views">
        ${Object.entries(VIEWS).map(([k, v]) => `<a class="view-tab ${k === view ? 'active' : ''}" href="#/jogo/${g.id}/${k}">${v}</a>`).join('')}
      </div>
    </div>
    <div class="view-body ${view === 'mural' ? 'full' : ''}" id="view"></div>`;

  $('#rm-cover')?.addEventListener('click', async () => {
    await save({ cover: null });
    renderGame(id, view);
  });
  $('#change-cover')?.addEventListener('click', uploadCover);
  $('#add-cover')?.addEventListener('click', uploadCover);

  // Links do jogo: chips que abrem em nova aba; clique direito ou ⋯ para editar/excluir.
  let links = (await attempt(() => api('GET', `/api/games/${g.id}/links`))) || [];
  const linksEl = $('#g-links');
  const renderLinks = () => {
    linksEl.replaceChildren();
    for (const l of links) {
      const chip = html(`<a class="link-chip" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer" title="${esc(l.url)}">
        <span class="link-icon">${linkIcon(l.url)}</span><span class="link-text">${esc(l.title || linkHost(l.url))}</span>
        <button class="link-more" title="Opções" aria-label="Opções do link">⋯</button></a>`);
      withMenu(chip, () => [
        { label: '↗ Abrir', onClick: () => window.open(l.url, '_blank', 'noopener') },
        { label: '✎ Editar', onClick: () => editLink(l, chip) },
        { label: '⧉ Copiar link', onClick: () => navigator.clipboard.writeText(l.url).then(() => toast('Link copiado')) },
        'sep',
        { label: '🗑 Excluir link', danger: true, onClick: async () => {
          if (!(await confirmDialog(`Excluir o link "${l.title || linkHost(l.url)}"?`, { detail: '' }))) return;
          await attempt(() => api('DELETE', `/api/links/${l.id}`));
          links = links.filter((x) => x.id !== l.id);
          renderLinks();
        } },
      ], $('.link-more', chip));
      linksEl.append(chip);
    }
    const add = html(`<button class="link-add" title="Adicionar link">${links.length ? '+' : '+ Adicionar link'}</button>`);
    add.addEventListener('click', () => editLink(null, add));
    linksEl.append(add);
  };
  function editLink(l, anchor) {
    const form = html(`<form class="link-form">
      <input class="input" name="url" placeholder="https://… (itch.io, GitHub, Drive, trailer…)" required>
      <input class="input" name="title" placeholder="Nome (opcional)" maxlength="120">
      <div class="link-form-actions"><button class="btn primary">${l ? 'Salvar' : 'Adicionar'}</button></div>
    </form>`);
    form.elements.url.value = l?.url || '';
    form.elements.title.value = l?.title || '';
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = { url: form.elements.url.value, title: form.elements.title.value };
      const saved = await attempt(() => (l ? api('PATCH', `/api/links/${l.id}`, body) : api('POST', `/api/games/${g.id}/links`, body)));
      if (!saved) return;
      closeMenu();
      links = l ? links.map((x) => (x.id === saved.id ? saved : x)) : [...links, saved];
      renderLinks();
    });
    menu(anchor || linksEl, [], { head: l ? 'Editar link' : 'Novo link', content: form });
    form.elements.url.focus();
  }
  renderLinks();
  $('#g-icon').addEventListener('click', (e) => emojiMenu(e.currentTarget, async (em) => {
    $('#g-icon').textContent = em;
    await save({ icon: em });
  }));
  inlineEdit($('#g-name'), (name) => (name ? save({ name }).then(() => (document.title = `${g.name} · GameDev+`)) : ($('#g-name').textContent = g.name)));
  $('#g-genre').addEventListener('change', (e) => save({ genre: e.target.value }));
  $('#g-status').addEventListener('click', (e) => {
    menu(e.currentTarget, Object.keys(STATUS).map((s) => ({
      label: statusTag(s), checked: g.status === s,
      onClick: async () => {
        await save({ status: s });
        $('#g-status').innerHTML = statusTag(s);
      },
    })), { head: 'Selecione a etapa' });
  });

  const el = $('#view');
  const rerender = () => renderGame(id, view);
  if (view === 'kanban') renderKanban(el, g);
  else if (view === 'mural') renderMural(el, g, rerender);
  else if (view === 'personagens') renderCharacters(el, g);
  else if (view === 'notas') renderIdeas(el, g);
  else renderOverview(el, g);
}

// --- Kanban ------------------------------------------------------------

let drag = null; // { kind: 'card' | 'column', id }

async function renderKanban(el, g) {
  const cols = await attempt(() => api('GET', `/api/games/${g.id}/kanban`));
  if (!cols) return;
  const reload = () => renderKanban(el, g);

  const cardMenu = (card) => [
    { label: '↗ Abrir', onClick: () => openCard(card.id, cols, reload) },
    'sep',
    ...cols.filter((c) => c.id !== card.column_id).map((c) => ({
      label: `→ Mover para ${esc(c.title)}`,
      onClick: async () => {
        await attempt(() => api('PATCH', `/api/cards/${card.id}`, { column_id: c.id }));
        reload();
      },
    })),
    'sep',
    { label: '🗑 Excluir card', danger: true, onClick: async () => {
      if (!(await confirmDialog(`Excluir o card "${card.title}"?`))) return;
      await attempt(() => api('DELETE', `/api/cards/${card.id}`));
      reload();
    } },
  ];

  el.innerHTML = '<div class="board" id="board"></div>';
  const board = $('#board', el);

  cols.forEach((col) => {
    const c = html(`
      <section class="column" data-id="${col.id}">
        <div class="column-head" draggable="true">
          <span class="column-title">${esc(col.title)}</span>
          <span class="count">${col.cards.length}</span>
          <span class="spacer"></span>
          <button class="icon-btn" data-act="menu" title="Opções">⋯</button>
          <button class="icon-btn" data-act="add" title="Novo card">+</button>
        </div>
        <div class="cards"></div>
        <button class="btn add-card">+ Novo</button>
      </section>`);
    const list = $('.cards', c);
    col.cards.forEach((card) => list.append(cardEl(card, () => openCard(card.id, cols, reload), () => cardMenu(card))));

    const title = $('.column-title', c);
    const head = $('.column-head', c);
    const editTitle = () => {
      inlineEdit(title, async (t) => {
        if (t) await attempt(() => api('PATCH', `/api/columns/${col.id}`, { title: t }));
        else title.textContent = col.title;
      });
      title.classList.add('editing');
      head.draggable = false;
      title.focus();
      document.getSelection().selectAllChildren(title);
      title.addEventListener('blur', () => {
        title.classList.remove('editing');
        title.contentEditable = 'false';
        head.draggable = true;
      }, { once: true });
    };
    title.addEventListener('click', editTitle);

    withMenu(head, () => [
      { label: '+ Novo card', onClick: () => addCardForm(c, col, reload, cardMenu) },
      { label: '✎ Renomear', onClick: editTitle },
      'sep',
      { label: '🗑 Excluir coluna', danger: true, onClick: async () => {
        const detail = col.cards.length ? `Os ${col.cards.length} cards dela também serão apagados.` : 'Isso não pode ser desfeito.';
        if (!(await confirmDialog(`Excluir a coluna "${col.title}"?`, { detail }))) return;
        await attempt(() => api('DELETE', `/api/columns/${col.id}`));
        reload();
      } },
    ], $('[data-act=menu]', c));
    const startAdd = () => addCardForm(c, col, reload, cardMenu);
    $('[data-act=add]', c).addEventListener('click', startAdd);
    $('.add-card', c).addEventListener('click', startAdd);

    bindColumnDnD(c, col, board, reload);
    board.append(c);
  });

  const addCol = html('<button class="btn add-column">+ Adicionar coluna</button>');
  addCol.addEventListener('click', async () => {
    const col = await attempt(() => api('POST', `/api/games/${g.id}/columns`, { title: 'Nova coluna' }));
    if (!col) return;
    await reload();
    $(`.column[data-id="${col.id}"] .column-title`, el)?.click();
  });
  board.append(addCol);
}

function cardEl(card, onOpen, buildMenu) {
  const c = html(`
    <div class="card" draggable="true" data-id="${card.id}">
      <button class="icon-btn more-btn" title="Opções" aria-label="Opções">⋯</button>
      ${card.label ? `<div>${labelTag(card.label)}</div>` : ''}
      <div class="card-title">${esc(card.title)}</div>
      ${card.description || card.comment_count ? `<div class="card-meta">
        ${card.description ? '<span title="Tem descrição">≡</span>' : ''}
        ${card.comment_count ? `<span title="Comentários">💬 ${card.comment_count}</span>` : ''}
      </div>` : ''}
    </div>`);
  c.addEventListener('click', onOpen);
  withMenu(c, buildMenu, $('.more-btn', c));
  c.addEventListener('dragstart', (e) => {
    drag = { kind: 'card', id: card.id };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', '');
    requestAnimationFrame(() => c.classList.add('dragging'));
  });
  c.addEventListener('dragend', () => {
    drag = null;
    c.classList.remove('dragging');
    $$('.drop-line').forEach((d) => d.remove());
  });
  return c;
}

function addCardForm(colEl, col, reload, cardMenu) {
  if ($('.new-card', colEl)) return $('.new-card textarea', colEl).focus();
  const form = html('<div class="new-card"><textarea class="bare" rows="1" placeholder="Digite um nome…"></textarea></div>');
  $('.cards', colEl).append(form);
  const ta = $('textarea', form);
  autosize(ta);
  ta.focus();
  let saving = false;
  let added = false;
  ta.addEventListener('keydown', async (e) => {
    if (e.key === 'Escape') form.remove();
    if (e.key !== 'Enter' || e.shiftKey) return;
    e.preventDefault();
    const title = ta.value.trim();
    if (!title || saving) return;
    saving = true;
    const card = await attempt(() => api('POST', `/api/columns/${col.id}/cards`, { title }));
    saving = false;
    if (!card) return;
    added = true;
    col.cards.push(card);
    form.before(cardEl(card, () => openCard(card.id, null, reload), () => cardMenu(card)));
    $('.count', colEl).textContent = col.cards.length;
    ta.value = '';
    ta.style.height = 'auto';
  });
  ta.addEventListener('blur', () => {
    setTimeout(() => {
      if (!ta.value.trim()) form.remove();
      if (added) reload();
    }, 120);
  });
}

function bindColumnDnD(colEl, col, board, reload) {
  const list = $('.cards', colEl);
  const head = $('.column-head', colEl);

  head.addEventListener('dragstart', (e) => {
    drag = { kind: 'column', id: col.id };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', '');
    requestAnimationFrame(() => colEl.classList.add('dragging'));
  });
  head.addEventListener('dragend', () => {
    drag = null;
    colEl.classList.remove('dragging');
    $$('.drop-line-col').forEach((d) => d.classList.remove('drop-line-col'));
  });

  colEl.addEventListener('dragover', (e) => {
    if (!drag) return;
    e.preventDefault();
    if (drag.kind === 'card') {
      const siblings = $$('.card:not(.dragging)', list);
      const after = siblings.find((s) => e.clientY < s.getBoundingClientRect().top + s.offsetHeight / 2);
      const line = $('.drop-line') || html('<div class="drop-line"></div>');
      if (after) after.before(line);
      else list.append(line);
    } else {
      $$('.drop-line-col').forEach((d) => d.classList.remove('drop-line-col'));
      const cols = $$('.column:not(.dragging)', board);
      const after = cols.find((s) => e.clientX < s.getBoundingClientRect().left + s.offsetWidth / 2);
      after?.classList.add('drop-line-col');
    }
  });

  colEl.addEventListener('drop', async (e) => {
    e.preventDefault();
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.kind === 'card') {
      const line = $('.drop-line', list);
      const index = line ? $$('.card:not(.dragging), .drop-line', list).indexOf(line) : list.children.length;
      $$('.drop-line').forEach((l) => l.remove());
      await attempt(() => api('PATCH', `/api/cards/${d.id}`, { column_id: col.id, position: index }));
    } else {
      const target = $('.drop-line-col', board);
      const others = $$('.column', board).filter((c) => Number(c.dataset.id) !== d.id);
      const index = target ? others.indexOf(target) : others.length;
      await attempt(() => api('PATCH', `/api/columns/${d.id}`, { position: index }));
    }
    reload();
  });
}

async function openCard(id, cols, onClose) {
  const card = await attempt(() => api('GET', `/api/cards/${id}`));
  if (!card) return;
  const columns = cols || (await attempt(() => api('GET', `/api/games/${card.game_id}/kanban`))) || [];
  const colName = () => columns.find((c) => c.id === card.column_id)?.title || '—';

  const node = html(`
    <div class="modal">
      <div class="modal-top">
        <button class="icon-btn" data-act="more" title="Mais">⋯</button>
        <button class="icon-btn" data-act="close" title="Fechar">✕</button>
      </div>
      <div class="modal-title">${esc(card.title)}</div>
      <div class="props">
        <div class="prop"><div class="prop-name">▦ Coluna</div><div class="prop-value" data-prop="column"><span class="tag">${esc(colName())}</span></div></div>
        <div class="prop"><div class="prop-name">◈ Etiqueta</div><div class="prop-value" data-prop="label">${labelTag(card.label) || empty}</div></div>
        <div class="prop"><div class="prop-name">◷ Criado</div><div class="prop-value static">${fmtDate(card.created_at)}</div></div>
      </div>
      <hr>
      <textarea class="bare desc" placeholder="Adicione uma descrição, detalhes da ideia, links…">${esc(card.description)}</textarea>
      <hr>
      <div class="muted" style="font-size:12px;font-weight:500;margin-bottom:6px">Comentários</div>
      <div style="display:flex;gap:10px;align-items:flex-start">
        <span class="comment-dot">💬</span>
        <textarea class="bare" rows="1" data-comment placeholder="Adicionar um comentário… (Enter envia)"></textarea>
      </div>
      <div class="comments"></div>
    </div>`);
  const close = openModal(node, onClose);
  const patch = (p) => attempt(() => api('PATCH', `/api/cards/${id}`, p));

  $('[data-act=close]', node).addEventListener('click', close);
  $('[data-act=more]', node).addEventListener('click', (e) => menu(e.currentTarget, [
    { label: '🗑 Excluir card', danger: true, onClick: async () => {
      if (!(await confirmDialog(`Excluir o card "${card.title}"?`))) return;
      await attempt(() => api('DELETE', `/api/cards/${id}`));
      close();
    } },
  ]));
  inlineEdit($('.modal-title', node), (t) => (t ? patch({ title: t }).then(() => (card.title = t)) : null));

  $('[data-prop=column]', node).addEventListener('click', (e) => menu(e.currentTarget, columns.map((c) => ({
    label: esc(c.title), checked: c.id === card.column_id,
    onClick: async () => {
      if (await patch({ column_id: c.id })) {
        card.column_id = c.id;
        $('[data-prop=column]', node).innerHTML = `<span class="tag">${esc(c.title)}</span>`;
      }
    },
  })), { head: 'Mover para' }));

  $('[data-prop=label]', node).addEventListener('click', (e) => menu(e.currentTarget, Object.keys(LABELS).map((l) => ({
    label: l ? labelTag(l) : '<span class="faint">Sem etiqueta</span>', checked: l === card.label,
    onClick: async () => {
      if (await patch({ label: l })) {
        card.label = l;
        $('[data-prop=label]', node).innerHTML = labelTag(l) || empty;
      }
    },
  })), { head: 'Etiqueta' }));

  const desc = $('.desc', node);
  autosize(desc);
  desc.addEventListener('change', () => patch({ description: desc.value }));

  const drawComments = () => {
    $('.comments', node).innerHTML = card.comments.map((c) => `
      <div class="comment" data-id="${c.id}">
        <span class="comment-dot">✎</span>
        <div style="flex:1"><div class="comment-date">${fmtDate(c.created_at)}</div><div class="comment-body">${esc(c.body)}</div></div>
        <button class="icon-btn" title="Excluir">✕</button>
      </div>`).join('');
    $$('.comment', node).forEach((row) => {
      const cid = Number(row.dataset.id);
      const remove = async () => {
        await attempt(() => api('DELETE', `/api/comments/${cid}`));
        card.comments = card.comments.filter((c) => c.id !== cid);
        drawComments();
      };
      $('.icon-btn', row).addEventListener('click', remove);
      withMenu(row, () => [{ label: '🗑 Excluir comentário', danger: true, onClick: remove }]);
    });
  };
  drawComments();

  const input = $('[data-comment]', node);
  autosize(input);
  input.addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter' || e.shiftKey) return;
    e.preventDefault();
    const body = input.value.trim();
    if (!body) return;
    const c = await attempt(() => api('POST', `/api/cards/${id}/comments`, { body }));
    if (!c) return;
    card.comments.unshift(c);
    input.value = '';
    drawComments();
  });
}

// --- Mural -------------------------------------------------------------

let muralPaste = null;
document.addEventListener('paste', (e) => {
  if (muralPaste && !isTyping() && !layer.childElementCount) muralPaste(e);
});
window.addEventListener('hashchange', () => (muralPaste = null));

// Tela cheia do mural: o mapa cobre a janela (CSS) e, se o navegador deixar, a tela inteira.
// Cobrir a janela em vez de pôr só o mural em fullscreen mantém menus e modais visíveis.
function setMuralFull(on) {
  const was = document.body.classList.contains('mural-full');
  if (on === was) return;
  document.body.classList.toggle('mural-full', on);
  const btn = $('[data-act=full]');
  if (btn) {
    btn.textContent = on ? '✕ Sair da tela cheia' : '⛶';
    btn.title = on ? 'Sair da tela cheia (F ou Esc)' : 'Tela cheia (F)';
    btn.classList.toggle('icon-btn', !on);
    btn.classList.toggle('btn', on);
  }
  if (on) document.documentElement.requestFullscreen?.().catch(() => {});
  else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
// Esc do navegador sai do fullscreen: sai do modo tela cheia junto.
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) setMuralFull(false);
});

async function renderMural(el, g, rerenderGame) {
  const items = await attempt(() => api('GET', `/api/games/${g.id}/board`));
  if (!items) return;
  let selected = null;

  el.innerHTML = `
    <div class="mural-bar">
      <button class="btn" data-act="note">+ Nota</button>
      <button class="btn" data-act="image">+ Imagem</button>
      <span class="faint" style="font-size:12px;margin-left:8px">Roda do mouse: zoom · segure o botão direito para mover · clique duplo cria nota · cole ou solte imagens · F: tela cheia</span>
      <span class="spacer"></span>
      <button class="icon-btn" data-zoom="-1" title="Diminuir zoom">−</button>
      <button class="btn zoom-label" title="Enquadrar tudo"></button>
      <button class="icon-btn" data-zoom="1" title="Aumentar zoom">+</button>
      <button class="icon-btn" data-act="full" title="Tela cheia (F)">⛶</button>
    </div>
    <div class="mural"><div class="canvas"></div></div>`;

  const mural = $('.mural', el);
  const canvas = $('.canvas', el);

  // Câmera do mapa: deslocamento (x, y) em pixels de tela e zoom. Fica guardada por jogo.
  const cam = ui.cams[g.id] ??= { x: 40, y: 40, zoom: 1, fitted: false };
  const MIN_ZOOM = 0.1;
  const MAX_ZOOM = 3;

  const applyCam = () => {
    canvas.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.zoom})`;
    mural.style.backgroundSize = `${22 * cam.zoom}px ${22 * cam.zoom}px`;
    mural.style.backgroundPosition = `${cam.x}px ${cam.y}px`;
    $('.zoom-label', el).textContent = `${Math.round(cam.zoom * 100)}%`;
  };
  // Zoom mantendo fixo o ponto do mapa que está sob (clientX, clientY).
  const zoomAt = (clientX, clientY, zoom) => {
    const r = mural.getBoundingClientRect();
    const px = clientX - r.left;
    const py = clientY - r.top;
    const wx = (px - cam.x) / cam.zoom;
    const wy = (py - cam.y) / cam.zoom;
    cam.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
    cam.x = px - wx * cam.zoom;
    cam.y = py - wy * cam.zoom;
    applyCam();
  };
  const zoomCenter = (factor) => {
    const r = mural.getBoundingClientRect();
    zoomAt(r.left + r.width / 2, r.top + r.height / 2, cam.zoom * factor);
  };
  // Enquadra todos os itens na tela (ou volta à origem se o mapa estiver vazio).
  const fitView = () => {
    const nodes = $$('.bitem', canvas);
    if (!nodes.length) {
      Object.assign(cam, { x: 40, y: 40, zoom: 1 });
      return applyCam();
    }
    const box = nodes.reduce((b, n) => ({
      x1: Math.min(b.x1, n.offsetLeft), y1: Math.min(b.y1, n.offsetTop),
      x2: Math.max(b.x2, n.offsetLeft + n.offsetWidth), y2: Math.max(b.y2, n.offsetTop + n.offsetHeight),
    }), { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity });
    const pad = 40;
    const zoom = Math.min(1, (mural.clientWidth - pad * 2) / (box.x2 - box.x1), (mural.clientHeight - pad * 2) / (box.y2 - box.y1));
    cam.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
    cam.x = (mural.clientWidth - (box.x2 - box.x1) * cam.zoom) / 2 - box.x1 * cam.zoom;
    cam.y = (mural.clientHeight - (box.y2 - box.y1) * cam.zoom) / 2 - box.y1 * cam.zoom;
    applyCam();
  };

  $$('[data-zoom]', el).forEach((b) => b.addEventListener('click', () => zoomCenter(Number(b.dataset.zoom) > 0 ? 1.2 : 1 / 1.2)));
  $('.zoom-label', el).addEventListener('click', fitView);
  $('[data-act=full]', el).addEventListener('click', () => setMuralFull(!document.body.classList.contains('mural-full')));
  mural.addEventListener('wheel', (e) => {
    e.preventDefault();
    const delta = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY; // Firefox manda em linhas
    zoomAt(e.clientX, e.clientY, cam.zoom * Math.exp(-delta * 0.0015));
  }, { passive: false });

  const toCanvas = (clientX, clientY) => {
    const r = mural.getBoundingClientRect();
    return { x: (clientX - r.left - cam.x) / cam.zoom, y: (clientY - r.top - cam.y) / cam.zoom };
  };
  const viewCenter = () => {
    const r = mural.getBoundingClientRect();
    const p = toCanvas(r.left + r.width / 2, r.top + r.height / 2);
    return { x: Math.round(p.x - 110), y: Math.round(p.y - 60) };
  };
  // Clique no "fundo" do mapa (fora de qualquer item).
  const isBackground = (target) => target === mural || target === canvas || target.classList.contains('mural-hint');

  const hint = () => {
    $('.mural-hint', mural)?.remove();
    if (!items.length) mural.append(html('<div class="mural-hint">Mural vazio<br>Cole imagens de referência ou dê um clique duplo para escrever</div>'));
  };

  // Barra flutuante do item selecionado.
  const bar = html('<div class="float-bar" hidden></div>');
  const nodeOf = (it) => $(`.bitem[data-id="${it.id}"]`, canvas);
  const select = (it) => {
    selected = it;
    $$('.bitem.selected', canvas).forEach((n) => n.classList.remove('selected'));
    if (!it) {
      bar.hidden = true;
      return;
    }
    nodeOf(it)?.classList.add('selected');
    drawBar();
  };
  const drawBar = () => {
    const it = selected;
    if (!it) return;
    bar.hidden = false;
    bar.style.left = `${it.x}px`;
    bar.style.top = `${it.y}px`;
    if (it.type === 'note') {
      bar.innerHTML = NOTE_COLORS.map((c) => `<button class="swatch ${c === it.color ? 'on' : ''}" style="--bk:var(--bk-${c})" data-color="${c}" title="${c}"></button>`).join('') +
        '<span class="sep"></span><button class="btn danger" data-act="del">Excluir</button>';
    } else {
      bar.innerHTML = `<button class="btn" data-act="open">Abrir</button><button class="btn" data-act="caption">Legenda</button>
        ${g.cover === it.filename ? '<span class="faint" style="font-size:12px;padding:0 6px">★ Capa</span>' : '<button class="btn" data-act="cover">Usar como capa</button>'}
        <span class="sep"></span><button class="btn danger" data-act="del">Excluir</button>`;
    }
  };

  const setColor = (it, color) => {
    it.color = color;
    nodeOf(it)?.style.setProperty('--bk', `var(--bk-${color})`);
    drawBar();
    attempt(() => api('PATCH', `/api/board/${it.id}`, { color }));
  };
  const setCover = async (it) => {
    await attempt(() => api('PATCH', `/api/games/${g.id}`, { cover: it.filename }));
    toast('Capa atualizada');
    rerenderGame();
  };

  bar.addEventListener('pointerdown', (e) => e.stopPropagation());
  bar.addEventListener('click', async (e) => {
    const it = selected;
    const b = e.target.closest('button');
    if (!it || !b) return;
    if (b.dataset.color) setColor(it, b.dataset.color);
    else if (b.dataset.act === 'del') await removeItem(it);
    else if (b.dataset.act === 'open') lightbox(`/uploads/${it.filename}`);
    else if (b.dataset.act === 'caption') startEdit(it, nodeOf(it));
    else if (b.dataset.act === 'cover') await setCover(it);
  });

  const removeItem = async (it) => {
    const what = it.type === 'image' ? 'esta imagem' : 'esta nota';
    if (!(await confirmDialog(`Excluir ${what} do mural?`))) return;
    await attempt(() => api('DELETE', `/api/board/${it.id}`));
    items.splice(items.indexOf(it), 1);
    nodeOf(it)?.remove();
    select(null);
    hint();
    if (it.filename && it.filename === g.cover) rerenderGame();
  };

  const itemMenu = (it) => {
    const node = nodeOf(it);
    if (it.type === 'note') {
      return [
        { label: '✎ Editar texto', onClick: () => startEdit(it, node) },
        'sep',
        ...NOTE_COLORS.map((c) => ({ label: `<span class="swatch" style="--bk:var(--bk-${c})"></span> ${c === 'default' ? 'Padrão' : c}`, checked: it.color === c, onClick: () => setColor(it, c) })),
        'sep',
        { label: '🗑 Excluir nota', danger: true, onClick: () => removeItem(it) },
      ];
    }
    return [
      { label: '↗ Abrir imagem', onClick: () => lightbox(`/uploads/${it.filename}`) },
      { label: '✎ Legenda', onClick: () => startEdit(it, node) },
      ...(g.cover === it.filename ? [] : [{ label: '★ Usar como capa', onClick: () => setCover(it) }]),
      'sep',
      { label: '🗑 Excluir imagem', danger: true, onClick: () => removeItem(it) },
    ];
  };

  const startEdit = (it, node) => {
    const field = $(it.type === 'note' ? '.text' : '.caption', node);
    node.classList.add('editing');
    field.contentEditable = 'plaintext-only';
    field.focus();
    document.getSelection().selectAllChildren(field);
    document.getSelection().collapseToEnd();
    field.addEventListener('blur', () => {
      node.classList.remove('editing');
      field.contentEditable = 'false';
      const text = field.innerText.replace(/\n$/, '');
      if (text !== it.text) {
        it.text = text;
        attempt(() => api('PATCH', `/api/board/${it.id}`, { text }));
      }
    }, { once: true });
    field.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') field.blur();
    });
  };

  const itemEl = (it) => {
    const node = it.type === 'note'
      ? html(`<div class="bitem note"><div class="text">${esc(it.text)}</div><div class="resize"></div></div>`)
      : html(`<div class="bitem image"><img src="/uploads/${esc(it.filename)}" alt="" draggable="false"><div class="caption">${esc(it.text)}</div><div class="resize"></div></div>`);
    node.dataset.id = it.id;
    Object.assign(node.style, { left: `${it.x}px`, top: `${it.y}px`, width: `${it.w}px`, zIndex: it.z });
    node.style.setProperty('--bk', `var(--bk-${it.color})`);

    node.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      if (it.type === 'note') startEdit(it, node);
      else lightbox(`/uploads/${it.filename}`);
    });
    node.addEventListener('contextmenu', (e) => {
      if (node.classList.contains('editing')) return;
      e.preventDefault();
      e.stopPropagation();
      select(it);
      menu(e, itemMenu(it));
    });

    node.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || node.classList.contains('editing')) return;
      e.stopPropagation();
      e.preventDefault();
      if (isTyping()) document.activeElement.blur();
      select(it);
      const resizing = e.target.classList.contains('resize');
      const start = { px: e.clientX, py: e.clientY, x: it.x, y: it.y, w: it.w };
      let moved = false;
      node.setPointerCapture(e.pointerId);
      node.classList.add('moving');

      const onMove = (ev) => {
        const dx = (ev.clientX - start.px) / cam.zoom;
        const dy = (ev.clientY - start.py) / cam.zoom;
        if (!moved && Math.abs(dx) + Math.abs(dy) < 3) return;
        moved = true;
        if (resizing) {
          it.w = Math.max(100, Math.round(start.w + dx));
          node.style.width = `${it.w}px`;
        } else {
          it.x = Math.round(start.x + dx);
          it.y = Math.round(start.y + dy);
          node.style.left = `${it.x}px`;
          node.style.top = `${it.y}px`;
          drawBar();
        }
      };
      const onUp = async () => {
        node.removeEventListener('pointermove', onMove);
        node.removeEventListener('pointerup', onUp);
        node.classList.remove('moving');
        if (!moved) return;
        const saved = await attempt(() => api('PATCH', `/api/board/${it.id}`, { x: it.x, y: it.y, w: it.w, z: 'top' }));
        if (saved) {
          it.z = saved.z;
          node.style.zIndex = saved.z;
        }
      };
      node.addEventListener('pointermove', onMove);
      node.addEventListener('pointerup', onUp);
    });
    return node;
  };

  items.forEach((it) => canvas.append(itemEl(it)));
  canvas.append(bar);
  hint();
  applyCam();
  // Na primeira visita, enquadra tudo depois que as imagens têm tamanho.
  if (!cam.fitted) {
    cam.fitted = true;
    const imgs = $$('img', canvas).map((i) => i.decode().catch(() => {}));
    Promise.race([Promise.all(imgs), new Promise((r) => setTimeout(r, 1500))]).then(() => canvas.isConnected && fitView());
  }

  const addNote = async (pos, edit = true) => {
    const it = await attempt(() => api('POST', `/api/games/${g.id}/board`, { ...pos, text: '' }));
    if (!it) return;
    items.push(it);
    const node = itemEl(it);
    canvas.append(node);
    hint();
    select(it);
    if (edit) startEdit(it, node);
  };

  const uploadImages = async (files, pos) => {
    const imgs = [...files].filter((f) => f.type.startsWith('image/'));
    if (!imgs.length) return toast('Nenhuma imagem encontrada');
    const fd = new FormData();
    fd.append('x', Math.round(pos.x));
    fd.append('y', Math.round(pos.y));
    imgs.forEach((f) => fd.append('files', f, f.name || 'colada.png'));
    toast(`Enviando ${imgs.length} imagem(ns)…`);
    const created = await attempt(() => api('POST', `/api/games/${g.id}/board/images`, fd));
    if (!created) return;
    toast('Adicionado ao mural');
    if (!g.cover) return rerenderGame(); // primeira imagem virou capa
    created.forEach((it) => {
      items.push(it);
      canvas.append(itemEl(it));
    });
    hint();
  };

  mural.addEventListener('pointerdown', (e) => {
    if (e.button === 0 && isBackground(e.target)) select(null);
  });

  // Segurar o botão direito (ou o do meio) e arrastar move o mapa com a mãozinha.
  // Um clique direito sem arrastar continua abrindo o menu.
  let pan = null;
  let suppressMenu = false;
  mural.addEventListener('pointerdown', (e) => {
    if (e.button !== 2 && e.button !== 1) return;
    if (e.button === 1) e.preventDefault(); // evita o autoscroll do botão do meio
    pan = { x: e.clientX, y: e.clientY, camX: cam.x, camY: cam.y, moved: false, id: e.pointerId };
    suppressMenu = false;
    mural.classList.add('pan-ready');
  });
  mural.addEventListener('pointermove', (e) => {
    if (!pan || e.pointerId !== pan.id) return;
    const dx = e.clientX - pan.x;
    const dy = e.clientY - pan.y;
    if (!pan.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    if (!pan.moved) {
      pan.moved = true;
      // Só captura ao começar a arrastar, para o clique direito parado ainda chegar ao item.
      try { mural.setPointerCapture(e.pointerId); } catch { /* ponteiro já liberado */ }
      closeMenu(); // em sistemas que abrem o menu ao apertar, fecha ao começar a arrastar
      mural.classList.add('panning');
    }
    cam.x = pan.camX + dx;
    cam.y = pan.camY + dy;
    applyCam();
  });
  const endPan = (e) => {
    if (!pan || e.pointerId !== pan.id) return;
    suppressMenu = pan.moved;
    pan = null;
    mural.classList.remove('pan-ready', 'panning');
    // No Windows o menu de contexto chega depois de soltar; libera logo em seguida.
    setTimeout(() => (suppressMenu = false), 50);
  };
  mural.addEventListener('pointerup', endPan);
  mural.addEventListener('pointercancel', endPan);
  mural.addEventListener('contextmenu', (e) => {
    if (suppressMenu || pan?.moved) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
  mural.addEventListener('auxclick', (e) => {
    if (e.button === 1) e.preventDefault();
  });
  mural.addEventListener('dblclick', (e) => {
    if (!isBackground(e.target)) return;
    const p = toCanvas(e.clientX, e.clientY);
    addNote({ x: Math.round(p.x - 20), y: Math.round(p.y - 20) });
  });
  mural.addEventListener('contextmenu', (e) => {
    if (!isBackground(e.target)) return;
    e.preventDefault();
    const p = toCanvas(e.clientX, e.clientY);
    const pos = { x: Math.round(p.x), y: Math.round(p.y) };
    menu(e, [
      { label: '+ Nota aqui', onClick: () => addNote(pos) },
      { label: '+ Imagem aqui', onClick: async () => uploadImages(await pickFile('image/*', true), pos) },
    ]);
  });

  $('[data-act=note]', el).addEventListener('click', () => addNote(viewCenter()));
  $('[data-act=image]', el).addEventListener('click', async () => uploadImages(await pickFile('image/*', true), viewCenter()));

  mural.addEventListener('dragover', (e) => {
    if (![...e.dataTransfer.types].includes('Files')) return;
    e.preventDefault();
    mural.classList.add('drop');
  });
  mural.addEventListener('dragleave', (e) => {
    if (!mural.contains(e.relatedTarget)) mural.classList.remove('drop');
  });
  mural.addEventListener('drop', (e) => {
    e.preventDefault();
    mural.classList.remove('drop');
    if (e.dataTransfer.files.length) uploadImages(e.dataTransfer.files, toCanvas(e.clientX, e.clientY));
  });

  muralPaste = (e) => {
    const files = [...e.clipboardData.items].filter((i) => i.kind === 'file').map((i) => i.getAsFile());
    if (files.length) {
      e.preventDefault();
      uploadImages(files, viewCenter());
      return;
    }
    const text = e.clipboardData.getData('text/plain').trim();
    if (text) {
      e.preventDefault();
      api('POST', `/api/games/${g.id}/board`, { ...viewCenter(), text }).then((it) => {
        items.push(it);
        canvas.append(itemEl(it));
        hint();
        select(it);
      }).catch((err) => toast(err.message));
    }
  };

  document.addEventListener('keydown', function onKey(e) {
    if (!canvas.isConnected) return document.removeEventListener('keydown', onKey);
    if (isTyping() || layer.childElementCount || e.ctrlKey || e.metaKey || e.altKey) return;
    const full = document.body.classList.contains('mural-full');
    if (e.key === 'f' || e.key === 'F') return setMuralFull(!full);
    if (e.key === 'Escape') return selected ? select(null) : setMuralFull(false);
    if (selected && (e.key === 'Delete' || e.key === 'Backspace')) removeItem(selected);
  });
}

// --- Personagens -------------------------------------------------------

async function renderCharacters(el, g) {
  const list = await attempt(() => api('GET', `/api/games/${g.id}/characters`));
  if (!list) return;
  const reload = () => renderCharacters(el, g);

  el.innerHTML = `
    <div class="toolbar">
      <span class="muted">${list.length} personage${list.length === 1 ? 'm' : 'ns'}</span>
      <span class="spacer"></span>
      <button class="btn primary" data-act="new">Novo personagem</button>
    </div>
    <div class="gallery chars">
      ${list.map((c) => `
        <div class="folder char" data-id="${c.id}">
          <div class="folder-cover">${c.photo ? `<img src="/uploads/${esc(c.photo)}" alt="" loading="lazy">` : '<span class="big-icon faint">♟</span>'}</div>
          <button class="icon-btn more-btn" title="Opções" aria-label="Opções">⋯</button>
          <div class="folder-body">
            <div class="folder-name"><span>${esc(c.name)}</span></div>
            <div class="folder-meta">${roleTag(c.role)}${stageTag(c.stage)}</div>
            <div class="folder-meta faint">${c.model ? `<span>◆ ${esc(c.model_name || 'modelo 3D')}</span>` : '<span>sem modelo 3D</span>'}</div>
          </div>
        </div>`).join('')}
      <button class="folder new" data-act="new">+ Novo personagem</button>
    </div>`;

  const create = async () => {
    const c = await attempt(() => api('POST', `/api/games/${g.id}/characters`, { name: 'Novo personagem' }));
    if (c) openCharacter(c.id, reload, { focusName: true });
  };
  $$('[data-act=new]', el).forEach((b) => b.addEventListener('click', create));

  $$('.char', el).forEach((card) => {
    const c = list.find((x) => x.id === Number(card.dataset.id));
    card.addEventListener('click', () => openCharacter(c.id, reload));
    withMenu(card, () => [
      { label: '↗ Abrir', onClick: () => openCharacter(c.id, reload) },
      ...(c.photo ? [{ label: '⤢ Ver foto', onClick: () => lightbox(`/uploads/${c.photo}`) }] : []),
      ...(c.model ? [{ label: '⬇ Baixar modelo', onClick: () => downloadModel(c) }] : []),
      'sep',
      { label: '🗑 Excluir personagem', danger: true, onClick: () => deleteCharacter(c, reload) },
    ], $('.more-btn', card));
  });
}

async function deleteCharacter(c, after) {
  if (!(await confirmDialog(`Excluir "${c.name}"?`, { detail: 'A foto, o modelo 3D e a ficha serão apagados. Isso não pode ser desfeito.' }))) return false;
  if (!(await attempt(() => api('DELETE', `/api/characters/${c.id}`)))) return false;
  toast(`"${c.name}" excluído`);
  after?.();
  return true;
}

function downloadModel(c) {
  const a = html(`<a href="/uploads/${esc(c.model)}" download="${esc(c.model_name || c.model)}"></a>`);
  document.body.append(a);
  a.click();
  a.remove();
}

let modelViewerLoaded = false;
function ensureModelViewer() {
  if (modelViewerLoaded) return;
  modelViewerLoaded = true;
  const s = document.createElement('script');
  s.type = 'module';
  s.src = 'https://cdn.jsdelivr.net/npm/@google/model-viewer@3.5.0/dist/model-viewer.min.js';
  document.head.append(s);
}

async function openCharacter(id, onClose, { focusName = false } = {}) {
  let c = await attempt(() => api('GET', `/api/characters/${id}`));
  if (!c) return;

  const node = html('<div class="modal char-modal"></div>');
  const close = openModal(node, () => onClose?.());
  const patch = async (p) => {
    const updated = await attempt(() => api('PATCH', `/api/characters/${id}`, p));
    if (updated) c = updated;
    return updated;
  };
  const sendFile = async (kind, file) => {
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file, file.name || 'colada.png');
    toast(kind === 'model' ? 'Enviando modelo…' : 'Enviando foto…');
    const updated = await attempt(() => api('POST', `/api/characters/${id}/${kind}`, fd));
    if (!updated) return;
    c = updated;
    draw();
  };
  const removeFile = async (kind) => {
    const what = kind === 'model' ? 'o modelo 3D' : 'a foto';
    if (!(await confirmDialog(`Remover ${what} de "${c.name}"?`, { ok: 'Remover', detail: 'O arquivo será apagado do GameDev+.' }))) return;
    const updated = await attempt(() => api('DELETE', `/api/characters/${id}/${kind}`));
    if (!updated) return;
    c = updated;
    draw();
  };

  const draw = () => {
    const viewable = c.model && VIEWABLE_MODELS.test(c.model);
    if (viewable) ensureModelViewer();
    node.innerHTML = `
      <div class="modal-top">
        <button class="icon-btn" data-act="more" title="Mais">⋯</button>
        <button class="icon-btn" data-act="close" title="Fechar">✕</button>
      </div>
      <div class="char-hero">
        <div class="char-photo ${c.photo ? '' : 'empty'}" data-drop="photo">
          ${c.photo
            ? `<img src="/uploads/${esc(c.photo)}" alt="Foto de ${esc(c.name)}">
               <div class="char-photo-actions"><button class="btn" data-act="photo">Trocar</button><button class="btn" data-act="rm-photo">Remover</button></div>`
            : '<button class="btn" data-act="photo">+ Adicionar foto</button><span class="faint" style="font-size:12px">ou solte / cole uma imagem</span>'}
        </div>
        <div class="char-main">
          <div class="modal-title" data-name>${esc(c.name)}</div>
          <div class="props">
            <div class="prop"><div class="prop-name">♟ Papel</div><div class="prop-value" data-prop="role">${roleTag(c.role) || empty}</div></div>
            <div class="prop"><div class="prop-name">◈ Arte</div><div class="prop-value" data-prop="stage">${stageTag(c.stage)}</div></div>
            <div class="prop"><div class="prop-name">◆ Modelo 3D</div><div class="prop-value" data-prop="model">${c.model ? `<span class="file-chip">${esc(c.model_name || c.model)}</span>` : '<span class="faint">Enviar arquivo (.glb, .gltf, .fbx, .obj, .blend…)</span>'}</div></div>
            <div class="prop"><div class="prop-name">◷ Atualizado</div><div class="prop-value static">${fmtDate(c.updated_at)}</div></div>
          </div>
        </div>
      </div>
      ${viewable ? `<div class="viewer" data-drop="model"><model-viewer src="/uploads/${esc(c.model)}" camera-controls auto-rotate shadow-intensity="1" exposure="1.1" interaction-prompt="none" alt="Modelo 3D de ${esc(c.name)}"></model-viewer><span class="viewer-hint faint">Arraste para girar · role para zoom</span></div>`
        : c.model ? '<p class="faint" style="font-size:13px">Pré-visualização 3D disponível para .glb e .gltf. Este arquivo pode ser baixado pelo menu ⋯ do modelo.</p>' : ''}
      <hr>
      <div class="h3">Descrição</div>
      <textarea class="bare desc" placeholder="Quem é, história, personalidade, como se move, como luta…">${esc(c.description)}</textarea>
      <hr>
      <div class="h3">Atributos</div>
      <div class="attrs"></div>
      <button class="btn add-attr">+ Adicionar atributo</button>`;

    $('[data-act=close]', node).addEventListener('click', close);
    $('[data-act=more]', node).addEventListener('click', (e) => menu(e.currentTarget, [
      { label: '🗑 Excluir personagem', danger: true, onClick: async () => {
        if (await deleteCharacter(c)) close();
      } },
    ]));
    inlineEdit($('[data-name]', node), (name) => (name ? patch({ name }) : ($('[data-name]', node).textContent = c.name)));

    $$('[data-act=photo]', node).forEach((b) => b.addEventListener('click', async (e) => {
      e.stopPropagation();
      sendFile('photo', (await pickFile('image/*'))[0]);
    }));
    $('[data-act=rm-photo]', node)?.addEventListener('click', (e) => {
      e.stopPropagation();
      removeFile('photo');
    });
    const img = $('.char-photo img', node);
    img?.addEventListener('click', () => lightbox(img.src));

    $('[data-prop=role]', node).addEventListener('click', (e) => menu(e.currentTarget, Object.keys(ROLES).map((r) => ({
      label: r ? roleTag(r) : '<span class="faint">Sem papel</span>', checked: r === c.role,
      onClick: async () => { if (await patch({ role: r })) $('[data-prop=role]', node).innerHTML = roleTag(r) || empty; },
    })), { head: 'Papel no jogo' }));
    $('[data-prop=stage]', node).addEventListener('click', (e) => menu(e.currentTarget, Object.keys(STAGES).map((s) => ({
      label: stageTag(s), checked: s === c.stage,
      onClick: async () => { if (await patch({ stage: s })) $('[data-prop=stage]', node).innerHTML = stageTag(s); },
    })), { head: 'Etapa da arte' }));
    $('[data-prop=model]', node).addEventListener('click', async (e) => {
      const pick = async () => sendFile('model', (await pickFile('.glb,.gltf,.fbx,.obj,.blend,.vrm,.dae,.stl'))[0]);
      if (!c.model) return pick();
      menu(e.currentTarget, [
        { label: '⬇ Baixar', onClick: () => downloadModel(c) },
        { label: '⇄ Trocar arquivo', onClick: pick },
        'sep',
        { label: '🗑 Remover modelo', danger: true, onClick: () => removeFile('model') },
      ]);
    });

    const desc = $('.desc', node);
    autosize(desc);
    desc.addEventListener('change', () => patch({ description: desc.value }));

    drawAttrs();

    // Soltar arquivos: imagens viram a foto, modelos viram o modelo 3D.
    node.ondragover = (e) => {
      if ([...e.dataTransfer.types].includes('Files')) e.preventDefault();
    };
    node.ondrop = (e) => {
      const f = e.dataTransfer.files[0];
      if (!f) return;
      e.preventDefault();
      sendFile(f.type.startsWith('image/') ? 'photo' : 'model', f);
    };
  };

  const drawAttrs = () => {
    const box = $('.attrs', node);
    const attrs = c.attributes.length ? c.attributes : [];
    box.innerHTML = attrs.map((a, i) => `
      <div class="attr" data-i="${i}">
        <input class="bare attr-key" value="${esc(a.key)}" placeholder="Atributo">
        <textarea class="bare attr-value" rows="1" placeholder="Valor">${esc(a.value)}</textarea>
        <button class="icon-btn" title="Remover">✕</button>
      </div>`).join('') || '<p class="faint" style="margin:4px 0">Nenhum atributo. Ex.: Altura, Arma, Fraqueza, Arena…</p>';
    const read = () => $$('.attr', box).map((row) => ({ key: $('.attr-key', row).value, value: $('.attr-value', row).value }));
    $$('.attr', box).forEach((row) => {
      autosize($('.attr-value', row));
      $$('input, textarea', row).forEach((f) => f.addEventListener('change', () => patch({ attributes: read() })));
      $('.icon-btn', row).addEventListener('click', async () => {
        row.remove();
        await patch({ attributes: read() });
        drawAttrs();
      });
    });
    $('.add-attr', node).onclick = () => {
      c.attributes = [...read(), { key: '', value: '' }];
      drawAttrs();
      $$('.attr-key', box).at(-1)?.focus();
    };
  };

  node.addEventListener('paste', (e) => {
    if (isTyping()) return;
    const f = [...e.clipboardData.items].find((i) => i.kind === 'file')?.getAsFile();
    if (f?.type.startsWith('image/')) sendFile('photo', f);
  });

  draw();
  if (focusName) {
    const n = $('[data-name]', node);
    n.focus();
    document.getSelection().selectAllChildren(n);
  }
}

// --- Bloco de notas ----------------------------------------------------

// Ideias avulsas: escreve rápido, edita no lugar, manda para o kanban quando amadurecer.
async function renderIdeas(el, g) {
  const ideas = await attempt(() => api('GET', `/api/games/${g.id}/ideas`));
  if (!ideas) return;
  const reload = () => renderIdeas(el, g);

  el.innerHTML = `
    <div class="ideas">
      <form class="idea-capture" id="capture">
        <textarea class="bare" rows="1" placeholder="Jogue uma ideia aqui… (Enter salva, Shift+Enter quebra a linha)"></textarea>
      </form>
      <div class="idea-count faint">${ideas.length ? `${ideas.length} ideia${ideas.length === 1 ? '' : 's'} · clique para editar · clique direito para mais opções` : ''}</div>
      <div class="idea-list">
        ${ideas.map((i) => `
          <div class="idea" data-id="${i.id}">
            <div class="idea-body">${esc(i.body)}</div>
            <div class="idea-foot"><span>${timeAgo(i.created_at)}</span><span class="spacer"></span><button class="icon-btn more" title="Opções" aria-label="Opções da ideia">⋯</button></div>
          </div>`).join('') || '<p class="empty-ideas faint">Nada por aqui ainda. Anote qualquer coisa que surgir: uma mecânica, um nome, uma cena, um bug para lembrar.</p>'}
      </div>
    </div>`;

  const form = $('#capture', el);
  const ta = $('textarea', form);
  autosize(ta);
  ta.focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!ta.value.trim()) return;
    if (await attempt(() => api('POST', `/api/games/${g.id}/ideas`, { body: ta.value }))) reload();
  });
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  $$('.idea', el).forEach((row) => {
    const idea = ideas.find((i) => i.id === Number(row.dataset.id));
    const body = $('.idea-body', row);
    inlineEdit(body, async (text) => {
      if (!text) {
        body.textContent = idea.body;
        return;
      }
      const saved = await attempt(() => api('PATCH', `/api/ideas/${idea.id}`, { body: text }));
      if (saved) Object.assign(idea, saved);
    }, { multiline: true });
    const remove = async () => {
      if (!(await confirmDialog('Excluir esta ideia?', { detail: '' }))) return;
      await attempt(() => api('DELETE', `/api/ideas/${idea.id}`));
      reload();
    };
    const toKanban = async () => {
      const r = await attempt(() => api('POST', `/api/ideas/${idea.id}/kanban`));
      if (!r) return;
      toast(`Virou card em "${r.column}"`);
      reload();
    };
    withMenu(row, () => [
      { label: '✎ Editar', onClick: () => body.focus() },
      { label: '▦ Mandar para o kanban', onClick: toKanban },
      { label: '⧉ Copiar texto', onClick: () => navigator.clipboard.writeText(idea.body).then(() => toast('Copiado')) },
      'sep',
      { label: '🗑 Excluir ideia', danger: true, onClick: remove },
    ], $('.more', row));
  });
}

// --- Visão geral -------------------------------------------------------

async function renderOverview(el, g) {
  const notes = (await attempt(() => api('GET', `/api/games/${g.id}/notes`))) || [];

  el.innerHTML = `
    <div class="overview">
      <div class="stats">
        <a class="stat" href="#/jogo/${g.id}/kanban"><b>${g.card_count}</b><span>cards no kanban</span></a>
        <a class="stat" href="#/jogo/${g.id}/mural"><b>${g.board_count}</b><span>itens no mural</span></a>
        <a class="stat" href="#/jogo/${g.id}/personagens"><b>${g.character_count}</b><span>personagens</span></a>
        <a class="stat" href="#/jogo/${g.id}/notas"><b>${g.idea_count}</b><span>ideias no bloco</span></a>
        <div class="stat"><b>${notes.length}</b><span>entradas no diário</span></div>
      </div>

      <div class="h2">Pitch</div>
      <textarea class="bare pitch" id="pitch" placeholder="Do que se trata o jogo? Visão, público, plataformas, referências principais…">${esc(g.description)}</textarea>

      <div class="h2">Diário</div>
      <form class="journal-form" id="journal">
        <textarea class="textarea" rows="3" placeholder="O que rolou hoje? Decisões, problemas, feedback de playtest… (Ctrl+Enter publica)"></textarea>
        <button class="btn primary">Publicar</button>
      </form>
      <div id="entries">
        ${notes.map((n) => `
          <div class="entry" data-id="${n.id}">
            <div class="entry-date">${fmtDate(n.created_at)}</div>
            <div class="entry-body">${esc(n.body)}</div>
            <button class="icon-btn" title="Excluir">✕</button>
          </div>`).join('') || '<p class="faint">Nenhuma entrada ainda.</p>'}
      </div>

      <div class="danger-link"><button class="btn danger" id="del-game">🗑 Excluir jogo</button></div>
    </div>`;

  const pitch = $('#pitch', el);
  autosize(pitch);
  pitch.addEventListener('change', async () => {
    await attempt(() => api('PATCH', `/api/games/${g.id}`, { description: pitch.value }));
    toast('Salvo');
  });

  const form = $('#journal', el);
  const ta = $('textarea', form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!ta.value.trim()) return;
    if (await attempt(() => api('POST', `/api/games/${g.id}/notes`, { body: ta.value }))) renderOverview(el, g);
  });
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) form.requestSubmit();
  });

  $$('.entry', el).forEach((row) => {
    const remove = async () => {
      if (!(await confirmDialog('Excluir esta entrada do diário?'))) return;
      await attempt(() => api('DELETE', `/api/notes/${row.dataset.id}`));
      renderOverview(el, g);
    };
    $('.icon-btn', row).addEventListener('click', remove);
    withMenu(row, () => [{ label: '🗑 Excluir entrada', danger: true, onClick: remove }]);
  });

  $('#del-game', el).addEventListener('click', () => deleteGame(g));
}

route();
