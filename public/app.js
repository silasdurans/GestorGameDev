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
const NOTE_COLORS = ['default', 'gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'];
const EMOJIS = '🎮 🕹️ 👾 🎲 🃏 ♟️ 🧩 🗡️ 🛡️ 🏹 🔮 🧙 🐉 👻 💀 🤖 🚀 🛸 🌌 🪐 🏎️ ⚽ 🏰 🌲 🌊 🔥 ⚡ ❄️ 🌙 ☀️ 🍄 🐱 🦊 🐸 🐙 💎 🪙 🗺️ 🧪 🎵 🎨 💡 📦 ⭐ ❤️ 🏝️ 🧟 🦖'.split(' ');
const VIEWS = { kanban: '▦ Kanban', mural: '◫ Mural', geral: '≡ Visão geral' };

const app = document.getElementById('app');
const layer = document.getElementById('layer');
const ui = { statusFilter: '', search: '', zoom: 1 };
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
const isTyping = () => document.activeElement?.matches('input, textarea, [contenteditable]:not([contenteditable=false])');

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

// --- Menus e modais ----------------------------------------------------

let openMenuEl = null;
function closeMenu() {
  openMenuEl?.remove();
  openMenuEl = null;
}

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
    b.addEventListener('click', () => {
      closeMenu();
      it.onClick();
    });
    m.append(b);
  }
  document.body.append(m);
  const r = anchor.getBoundingClientRect();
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

function emojiMenu(anchor, onPick) {
  const grid = html('<div class="emoji-grid"></div>');
  EMOJIS.forEach((em) => {
    const b = html(`<button>${em}</button>`);
    b.addEventListener('click', () => {
      closeMenu();
      onPick(em);
    });
    grid.append(b);
  });
  menu(anchor, [], { head: 'Ícone', content: grid });
}

function openModal(node, onClose) {
  const back = html('<div class="backdrop"></div>');
  back.append(node);
  layer.append(back);
  const close = () => {
    if (!back.isConnected) return;
    // Garante que campos em edição salvem antes de fechar.
    document.activeElement?.blur();
    back.remove();
    document.removeEventListener('keydown', onKey);
    onClose?.();
  };
  const onKey = (e) => {
    if (e.key === 'Escape' && !openMenuEl && !isTyping()) close();
  };
  back.addEventListener('pointerdown', (e) => {
    if (e.target === back) close();
  });
  document.addEventListener('keydown', onKey);
  return close;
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

// --- Sidebar -----------------------------------------------------------

async function loadGames() {
  games = (await attempt(() => api('GET', '/api/games'))) || games;
  return games;
}

function renderSidebar(activeId) {
  const list = $('#side-games');
  list.innerHTML = games.length
    ? games.map((g) => `
        <a class="side-link ${g.id === activeId ? 'active' : ''}" href="#/jogo/${g.id}">
          <span class="side-icon">${esc(g.icon)}</span><span class="label">${esc(g.name)}</span>
        </a>`).join('')
    : '<div class="side-empty">Nenhum jogo ainda</div>';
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
  closeMenu();
  closeSidebar();
  layer.innerHTML = '';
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
  document.title = 'Gestor GameDev';

  app.innerHTML = `
    <div class="page wide">
      <div class="page-title">Jogos</div>
      <div class="page-sub">Todos os projetos do estúdio. Abra uma pasta para ver o kanban, o mural de referências e o diário.</div>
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
    <a class="folder" href="#/jogo/${g.id}">
      ${cover}
      <div class="folder-body">
        <div class="folder-name"><span>${esc(g.icon)}</span><span>${esc(g.name)}</span></div>
        <div class="folder-meta">${statusTag(g.status)}${g.genre ? `<span>${esc(g.genre)}</span>` : ''}</div>
        <div class="folder-meta faint">
          <span>${g.card_count} cards</span>·<span>${g.board_count} no mural</span>·<span>${timeAgo(g.updated_at)}</span>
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
  document.title = `${g.name} · Gestor GameDev`;
  setCrumbs([{ href: '#/', label: 'Início' }, { href: `#/jogo/${g.id}`, label: `${esc(g.icon)} ${esc(g.name)}` }]);

  const save = async (patch) => {
    const updated = await attempt(() => api('PATCH', `/api/games/${g.id}`, patch));
    if (updated) Object.assign(g, updated);
    await loadGames();
    renderSidebar(g.id);
    setCrumbs([{ href: '#/', label: 'Início' }, { href: `#/jogo/${g.id}`, label: `${esc(g.icon)} ${esc(g.name)}` }]);
    return updated;
  };

  app.innerHTML = `
    ${g.cover ? `<div class="cover" style="background-image:url('/uploads/${esc(g.cover)}')">
      <div class="cover-actions"><button class="btn" id="rm-cover">Remover capa</button></div></div>` : ''}
    <div class="game-head ${g.cover ? 'has-cover' : ''}">
      <button class="page-icon" id="g-icon" title="Trocar ícone">${esc(g.icon)}</button>
      <div class="game-title" id="g-name">${esc(g.name)}</div>
      <div class="props">
        <div class="prop"><div class="prop-name">◉ Etapa</div><div class="prop-value" id="g-status">${statusTag(g.status)}</div></div>
        <div class="prop"><div class="prop-name">≡ Gênero</div><div class="prop-value"><input class="bare" id="g-genre" value="${esc(g.genre)}" placeholder="Vazio" maxlength="80"></div></div>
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
  $('#g-icon').addEventListener('click', (e) => emojiMenu(e.currentTarget, async (em) => {
    $('#g-icon').textContent = em;
    await save({ icon: em });
  }));
  inlineEdit($('#g-name'), (name) => (name ? save({ name }).then(() => (document.title = `${g.name} · Gestor GameDev`)) : ($('#g-name').textContent = g.name)));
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
  else renderOverview(el, g);
}

// --- Kanban ------------------------------------------------------------

let drag = null; // { kind: 'card' | 'column', id }

async function renderKanban(el, g) {
  const cols = await attempt(() => api('GET', `/api/games/${g.id}/kanban`));
  if (!cols) return;
  const reload = () => renderKanban(el, g);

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
    col.cards.forEach((card) => list.append(cardEl(card, () => openCard(card.id, cols, reload))));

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

    $('[data-act=menu]', c).addEventListener('click', (e) => menu(e.currentTarget, [
      { label: '✎ Renomear', onClick: editTitle },
      { label: '🗑 Excluir coluna', danger: true, onClick: async () => {
        if (col.cards.length && !confirm(`Excluir "${col.title}" e seus ${col.cards.length} cards?`)) return;
        await attempt(() => api('DELETE', `/api/columns/${col.id}`));
        reload();
      } },
    ]));
    const startAdd = () => addCardForm(c, col, reload);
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

function cardEl(card, onOpen) {
  const c = html(`
    <div class="card" draggable="true" data-id="${card.id}">
      ${card.label ? `<div>${labelTag(card.label)}</div>` : ''}
      <div class="card-title">${esc(card.title)}</div>
      ${card.description || card.comment_count ? `<div class="card-meta">
        ${card.description ? '<span title="Tem descrição">≡</span>' : ''}
        ${card.comment_count ? `<span title="Comentários">💬 ${card.comment_count}</span>` : ''}
      </div>` : ''}
    </div>`);
  c.addEventListener('click', onOpen);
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

function addCardForm(colEl, col, reload) {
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
    form.before(cardEl(card, () => openCard(card.id, null, reload)));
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
        <div class="prop"><div class="prop-name">◈ Etiqueta</div><div class="prop-value" data-prop="label">${labelTag(card.label) || '<span class="faint">Vazio</span>'}</div></div>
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
      await attempt(() => api('DELETE', `/api/cards/${id}`));
      close();
    } },
  ]));
  inlineEdit($('.modal-title', node), (t) => (t ? patch({ title: t }) : null));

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
        $('[data-prop=label]', node).innerHTML = labelTag(l) || '<span class="faint">Vazio</span>';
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
    $$('.comment .icon-btn', node).forEach((b) => b.addEventListener('click', async () => {
      const cid = Number(b.closest('.comment').dataset.id);
      await attempt(() => api('DELETE', `/api/comments/${cid}`));
      card.comments = card.comments.filter((c) => c.id !== cid);
      drawComments();
    }));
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
  if (muralPaste && !isTyping()) muralPaste(e);
});
window.addEventListener('hashchange', () => (muralPaste = null));

async function renderMural(el, g, rerenderGame) {
  const items = await attempt(() => api('GET', `/api/games/${g.id}/board`));
  if (!items) return;
  let selected = null;

  el.innerHTML = `
    <div class="mural-bar">
      <button class="btn" data-act="note">+ Nota</button>
      <button class="btn" data-act="image">+ Imagem</button>
      <input type="file" accept="image/*" multiple hidden>
      <span class="faint" style="font-size:12px;margin-left:8px">Clique duplo cria uma nota · cole (Ctrl+V) ou solte imagens</span>
      <span class="spacer"></span>
      <button class="icon-btn" data-zoom="-1" title="Diminuir zoom">−</button>
      <span class="zoom-label"></span>
      <button class="icon-btn" data-zoom="1" title="Aumentar zoom">+</button>
    </div>
    <div class="mural"><div class="sizer"><div class="canvas"></div></div></div>`;

  const mural = $('.mural', el);
  const sizer = $('.sizer', el);
  const canvas = $('.canvas', el);
  const fileInput = $('input[type=file]', el);

  const applyZoom = () => {
    canvas.style.transform = `scale(${ui.zoom})`;
    sizer.style.width = `${4000 * ui.zoom}px`;
    sizer.style.height = `${3000 * ui.zoom}px`;
    $('.zoom-label', el).textContent = `${Math.round(ui.zoom * 100)}%`;
  };
  applyZoom();
  $$('[data-zoom]', el).forEach((b) => b.addEventListener('click', () => {
    ui.zoom = Math.min(2, Math.max(0.3, Math.round((ui.zoom + Number(b.dataset.zoom) * 0.1) * 10) / 10));
    applyZoom();
  }));

  const toCanvas = (clientX, clientY) => {
    const r = canvas.getBoundingClientRect();
    return { x: (clientX - r.left) / ui.zoom, y: (clientY - r.top) / ui.zoom };
  };
  const viewCenter = () => {
    const r = mural.getBoundingClientRect();
    const p = toCanvas(r.left + r.width / 2, r.top + r.height / 2);
    return { x: Math.round(p.x - 110), y: Math.round(p.y - 60) };
  };

  const hint = () => {
    $('.mural-hint', canvas)?.remove();
    if (!items.length) canvas.append(html('<div class="mural-hint">Mural vazio<br>Cole imagens de referência ou dê um clique duplo para escrever</div>'));
  };

  // Barra flutuante do item selecionado.
  const bar = html('<div class="float-bar" hidden></div>');
  const select = (it) => {
    selected = it;
    $$('.bitem.selected', canvas).forEach((n) => n.classList.remove('selected'));
    if (!it) {
      bar.hidden = true;
      return;
    }
    $(`.bitem[data-id="${it.id}"]`, canvas)?.classList.add('selected');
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
  bar.addEventListener('pointerdown', (e) => e.stopPropagation());
  bar.addEventListener('click', async (e) => {
    const it = selected;
    const b = e.target.closest('button');
    if (!it || !b) return;
    const node = $(`.bitem[data-id="${it.id}"]`, canvas);
    if (b.dataset.color) {
      it.color = b.dataset.color;
      node.style.setProperty('--bk', `var(--bk-${it.color})`);
      drawBar();
      attempt(() => api('PATCH', `/api/board/${it.id}`, { color: it.color }));
    } else if (b.dataset.act === 'del') {
      await removeItem(it);
    } else if (b.dataset.act === 'open') {
      lightbox(`/uploads/${it.filename}`);
    } else if (b.dataset.act === 'caption') {
      startEdit(it, node);
    } else if (b.dataset.act === 'cover') {
      await attempt(() => api('PATCH', `/api/games/${g.id}`, { cover: it.filename }));
      toast('Capa atualizada');
      rerenderGame();
    }
  });

  const removeItem = async (it) => {
    if (it.type === 'image' && !confirm('Excluir esta imagem do mural?')) return;
    await attempt(() => api('DELETE', `/api/board/${it.id}`));
    items.splice(items.indexOf(it), 1);
    $(`.bitem[data-id="${it.id}"]`, canvas)?.remove();
    select(null);
    hint();
    if (it.filename && it.filename === g.cover) rerenderGame();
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
        const dx = (ev.clientX - start.px) / ui.zoom;
        const dy = (ev.clientY - start.py) / ui.zoom;
        if (!moved && Math.abs(dx) + Math.abs(dy) < 3) return;
        moved = true;
        if (resizing) {
          it.w = Math.max(100, Math.round(start.w + dx));
          node.style.width = `${it.w}px`;
        } else {
          it.x = Math.max(0, Math.round(start.x + dx));
          it.y = Math.max(0, Math.round(start.y + dy));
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

  canvas.addEventListener('pointerdown', (e) => {
    if (e.target === canvas || e.target.classList.contains('mural-hint')) select(null);
  });
  canvas.addEventListener('dblclick', (e) => {
    if (e.target !== canvas) return;
    const p = toCanvas(e.clientX, e.clientY);
    addNote({ x: Math.round(p.x - 20), y: Math.round(p.y - 20) });
  });

  $('[data-act=note]', el).addEventListener('click', () => addNote(viewCenter()));
  $('[data-act=image]', el).addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => uploadImages(fileInput.files, viewCenter()));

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
    if (!selected || isTyping() || layer.childElementCount) return;
    if (e.key === 'Delete' || e.key === 'Backspace') removeItem(selected);
    if (e.key === 'Escape') select(null);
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

  $$('.entry .icon-btn', el).forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Excluir esta entrada do diário?')) return;
    await attempt(() => api('DELETE', `/api/notes/${b.closest('.entry').dataset.id}`));
    renderOverview(el, g);
  }));

  $('#del-game', el).addEventListener('click', async () => {
    if (!confirm(`Excluir "${g.name}" com kanban, mural e diário? Isso não pode ser desfeito.`)) return;
    await attempt(() => api('DELETE', `/api/games/${g.id}`));
    location.hash = '#/';
  });
}

route();
