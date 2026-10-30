const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');
const { db, UPLOAD_DIR } = require('./db');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';

const STATUSES = ['ideia', 'pre_producao', 'producao', 'polimento', 'lancado', 'pausado'];
const LABELS = ['', 'ideia', 'tarefa', 'bug', 'arte', 'audio', 'design'];
const NOTE_COLORS = ['default', 'gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'];
const DEFAULT_COLUMNS = ['Ideias', 'A fazer', 'Fazendo', 'Feito'];
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif'];
const ROLES = ['', 'jogavel', 'gigante', 'ameaca', 'inimigo', 'npc'];
const STAGES = ['conceito', 'modelado', 'rigado', 'animado', 'no_jogo'];
const MODEL_EXTS = ['.glb', '.gltf', '.fbx', '.obj', '.blend', '.vrm', '.dae', '.stl'];

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d' }));

const storage = multer.diskStorage({
  destination: UPLOAD_DIR,
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().slice(0, 8);
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, IMAGE_TYPES.includes(file.mimetype)),
});
const uploadModel = multer({
  storage,
  limits: { fileSize: 300 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, MODEL_EXTS.includes(path.extname(file.originalname).toLowerCase())),
});

// Wrap handlers so thrown errors become JSON responses.
const h = (fn) => (req, res) => {
  try {
    const out = fn(req, res);
    if (out !== undefined) res.json(out);
  } catch (err) {
    (req.files || []).forEach((f) => removeFile(f.filename));
    if (req.file) removeFile(req.file.filename);
    res.status(err.status || 500).json({ error: err.message });
  }
};

function fail(status, message) {
  const err = new Error(message);
  err.status = status;
  throw err;
}

const one = (sql, ...args) => db.prepare(sql).get(...args);
const all = (sql, ...args) => db.prepare(sql).all(...args);
const run = (sql, ...args) => db.prepare(sql).run(...args);

function find(table, id, label) {
  const row = one(`SELECT * FROM ${table} WHERE id = ?`, id);
  if (!row) fail(404, `${label} não encontrado`);
  return row;
}

function touch(gameId) {
  run("UPDATE games SET updated_at = datetime('now') WHERE id = ?", gameId);
}

function removeFile(filename) {
  if (filename) fs.rm(path.join(UPLOAD_DIR, path.basename(filename)), { force: true }, () => {});
}

// Apaga o arquivo só se nenhum jogo, mural ou personagem ainda apontar para ele.
function removeIfUnused(filename) {
  if (!filename) return;
  const used = one('SELECT 1 FROM games WHERE cover = ?', filename)
    || one('SELECT 1 FROM board_items WHERE filename = ?', filename)
    || one('SELECT 1 FROM characters WHERE photo = ? OR model = ?', filename, filename);
  if (!used) removeFile(filename);
}

// Reordena uma lista (colunas de um jogo ou cards de uma coluna) colocando `id` no índice `index`.
function placeAt(table, scopeCol, scopeVal, id, index) {
  const ids = all(`SELECT id FROM ${table} WHERE ${scopeCol} = ? AND id != ? ORDER BY position, id`, scopeVal, id).map((r) => r.id);
  const i = Math.max(0, Math.min(Number.isInteger(index) ? index : ids.length, ids.length));
  ids.splice(i, 0, id);
  const upd = db.prepare(`UPDATE ${table} SET position = ? WHERE id = ?`);
  ids.forEach((rowId, pos) => upd.run(pos, rowId));
}

const str = (v, fallback = '') => (v === undefined || v === null ? fallback : String(v));

// --- Jogos (pastas) ----------------------------------------------------

const GAME_SUMMARY = `
  SELECT g.*,
    (SELECT COUNT(*) FROM cards WHERE game_id = g.id) AS card_count,
    (SELECT COUNT(*) FROM board_items WHERE game_id = g.id) AS board_count,
    (SELECT COUNT(*) FROM notes WHERE game_id = g.id) AS note_count,
    (SELECT COUNT(*) FROM characters WHERE game_id = g.id) AS character_count,
    (SELECT COUNT(*) FROM ideas WHERE game_id = g.id) AS idea_count
  FROM games g`;

function gameSummary(id) {
  const g = one(`${GAME_SUMMARY} WHERE g.id = ?`, id);
  if (!g) fail(404, 'Jogo não encontrado');
  return g;
}

app.get('/api/games', h(() => {
  const games = all(`${GAME_SUMMARY} ORDER BY g.updated_at DESC`);
  // Miniaturas do mural para a prévia da "pasta".
  const thumbs = db.prepare("SELECT filename FROM board_items WHERE game_id = ? AND type = 'image' ORDER BY z DESC, id DESC LIMIT 3");
  return games.map((g) => ({ ...g, thumbs: thumbs.all(g.id).map((t) => t.filename) }));
}));

app.post('/api/games', h((req, res) => {
  const name = str(req.body.name).trim();
  if (!name) fail(400, 'Nome é obrigatório');
  const status = STATUSES.includes(req.body.status) ? req.body.status : 'ideia';
  const { lastInsertRowid: id } = run(
    'INSERT INTO games (name, genre, description, status, icon) VALUES (?, ?, ?, ?, ?)',
    name, str(req.body.genre), str(req.body.description), status, str(req.body.icon).trim().slice(0, 16) || '🎮',
  );
  const col = db.prepare('INSERT INTO columns (game_id, title, position) VALUES (?, ?, ?)');
  DEFAULT_COLUMNS.forEach((t, i) => col.run(id, t, i));
  res.status(201);
  return gameSummary(id);
}));

app.get('/api/games/:id', h((req) => gameSummary(req.params.id)));

app.patch('/api/games/:id', h((req) => {
  const g = find('games', req.params.id, 'Jogo');
  const b = req.body;
  let cover = g.cover;
  if (b.cover !== undefined) {
    // Capa só pode ser uma imagem que já está no mural deste jogo (ou nenhuma). Enviar uma nova: POST /cover.
    if (b.cover && b.cover !== g.cover && !one("SELECT 1 FROM board_items WHERE game_id = ? AND filename = ?", g.id, b.cover)) fail(400, 'Imagem inválida');
    cover = b.cover || null;
  }
  run(`UPDATE games SET name = ?, genre = ?, description = ?, status = ?, icon = ?, cover = ?, updated_at = datetime('now') WHERE id = ?`,
    str(b.name, g.name).trim() || g.name,
    str(b.genre, g.genre),
    str(b.description, g.description),
    STATUSES.includes(b.status) ? b.status : g.status,
    b.icon !== undefined && str(b.icon).trim() ? str(b.icon).trim().slice(0, 16) : g.icon,
    cover,
    g.id,
  );
  if (cover !== g.cover) removeIfUnused(g.cover);
  return gameSummary(g.id);
}));

app.post('/api/games/:id/cover', upload.single('file'), h((req) => {
  const g = find('games', req.params.id, 'Jogo');
  if (!req.file) fail(400, 'Envie uma imagem (PNG, JPG, GIF, WebP)');
  run("UPDATE games SET cover = ?, updated_at = datetime('now') WHERE id = ?", req.file.filename, g.id);
  removeIfUnused(g.cover);
  return gameSummary(g.id);
}));

app.delete('/api/games/:id', h((req) => {
  const g = find('games', req.params.id, 'Jogo');
  const files = [
    ...all('SELECT filename FROM board_items WHERE game_id = ? AND filename IS NOT NULL', g.id).map((r) => r.filename),
    ...all('SELECT photo, model FROM characters WHERE game_id = ?', g.id).flatMap((r) => [r.photo, r.model]),
  ];
  run('DELETE FROM games WHERE id = ?', g.id);
  [g.cover, ...files].forEach(removeIfUnused);
  return { ok: true };
}));

// --- Kanban ------------------------------------------------------------

app.get('/api/games/:id/kanban', h((req) => {
  const g = find('games', req.params.id, 'Jogo');
  const columns = all('SELECT * FROM columns WHERE game_id = ? ORDER BY position, id', g.id);
  const cards = all(`
    SELECT c.*, (SELECT COUNT(*) FROM card_comments WHERE card_id = c.id) AS comment_count
    FROM cards c WHERE c.game_id = ? ORDER BY c.position, c.id`, g.id);
  return columns.map((col) => ({ ...col, cards: cards.filter((c) => c.column_id === col.id) }));
}));

app.post('/api/games/:id/columns', h((req, res) => {
  const g = find('games', req.params.id, 'Jogo');
  const title = str(req.body.title).trim() || 'Nova coluna';
  const { n } = one('SELECT COUNT(*) AS n FROM columns WHERE game_id = ?', g.id);
  const { lastInsertRowid } = run('INSERT INTO columns (game_id, title, position) VALUES (?, ?, ?)', g.id, title, n);
  touch(g.id);
  res.status(201);
  return { ...find('columns', lastInsertRowid, 'Coluna'), cards: [] };
}));

app.patch('/api/columns/:id', h((req) => {
  const col = find('columns', req.params.id, 'Coluna');
  if (req.body.title !== undefined) run('UPDATE columns SET title = ? WHERE id = ?', str(req.body.title).trim() || col.title, col.id);
  if (req.body.position !== undefined) placeAt('columns', 'game_id', col.game_id, col.id, req.body.position);
  touch(col.game_id);
  return find('columns', col.id, 'Coluna');
}));

app.delete('/api/columns/:id', h((req) => {
  const col = one('SELECT * FROM columns WHERE id = ?', req.params.id);
  if (col) {
    run('DELETE FROM columns WHERE id = ?', col.id);
    touch(col.game_id);
  }
  return { ok: true };
}));

app.post('/api/columns/:id/cards', h((req, res) => {
  const col = find('columns', req.params.id, 'Coluna');
  const title = str(req.body.title).trim();
  if (!title) fail(400, 'Título é obrigatório');
  const { n } = one('SELECT COUNT(*) AS n FROM cards WHERE column_id = ?', col.id);
  const label = LABELS.includes(req.body.label) ? req.body.label : '';
  const { lastInsertRowid } = run('INSERT INTO cards (game_id, column_id, title, label, position) VALUES (?, ?, ?, ?, ?)', col.game_id, col.id, title, label, n);
  touch(col.game_id);
  res.status(201);
  return { ...find('cards', lastInsertRowid, 'Card'), comment_count: 0 };
}));

app.get('/api/cards/:id', h((req) => {
  const card = find('cards', req.params.id, 'Card');
  return { ...card, comments: all('SELECT * FROM card_comments WHERE card_id = ? ORDER BY created_at DESC, id DESC', card.id) };
}));

app.patch('/api/cards/:id', h((req) => {
  const card = find('cards', req.params.id, 'Card');
  const b = req.body;
  let columnId = card.column_id;
  if (b.column_id !== undefined) {
    const col = find('columns', b.column_id, 'Coluna');
    if (col.game_id !== card.game_id) fail(400, 'Coluna de outro jogo');
    columnId = col.id;
  }
  run(`UPDATE cards SET title = ?, description = ?, label = ?, column_id = ?, updated_at = datetime('now') WHERE id = ?`,
    str(b.title, card.title).trim() || card.title,
    str(b.description, card.description),
    LABELS.includes(b.label) ? b.label : card.label,
    columnId,
    card.id,
  );
  if (b.position !== undefined || columnId !== card.column_id) {
    placeAt('cards', 'column_id', columnId, card.id, b.position);
    if (columnId !== card.column_id) placeAt('cards', 'column_id', card.column_id, -1, 0); // renumera a coluna de origem
  }
  touch(card.game_id);
  return find('cards', card.id, 'Card');
}));

app.delete('/api/cards/:id', h((req) => {
  const card = one('SELECT * FROM cards WHERE id = ?', req.params.id);
  if (card) {
    run('DELETE FROM cards WHERE id = ?', card.id);
    touch(card.game_id);
  }
  return { ok: true };
}));

app.post('/api/cards/:id/comments', h((req, res) => {
  const card = find('cards', req.params.id, 'Card');
  const body = str(req.body.body).trim();
  if (!body) fail(400, 'Comentário vazio');
  const { lastInsertRowid } = run('INSERT INTO card_comments (card_id, body) VALUES (?, ?)', card.id, body);
  touch(card.game_id);
  res.status(201);
  return find('card_comments', lastInsertRowid, 'Comentário');
}));

app.delete('/api/comments/:id', h((req) => {
  run('DELETE FROM card_comments WHERE id = ?', req.params.id);
  return { ok: true };
}));

// --- Mural -------------------------------------------------------------

const num = (v, fallback) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : fallback);
const nextZ = (gameId) => one('SELECT COALESCE(MAX(z), 0) + 1 AS z FROM board_items WHERE game_id = ?', gameId).z;

app.get('/api/games/:id/board', h((req) => {
  const g = find('games', req.params.id, 'Jogo');
  return all('SELECT * FROM board_items WHERE game_id = ? ORDER BY z, id', g.id);
}));

app.post('/api/games/:id/board', h((req, res) => {
  const g = find('games', req.params.id, 'Jogo');
  const b = req.body;
  const { lastInsertRowid } = run(
    "INSERT INTO board_items (game_id, type, x, y, w, h, z, text, color) VALUES (?, 'note', ?, ?, ?, ?, ?, ?, ?)",
    g.id, num(b.x, 40), num(b.y, 40), num(b.w, 220), num(b.h, 0), nextZ(g.id), str(b.text),
    NOTE_COLORS.includes(b.color) ? b.color : 'default',
  );
  touch(g.id);
  res.status(201);
  return find('board_items', lastInsertRowid, 'Item');
}));

app.post('/api/games/:id/board/images', upload.array('files', 30), h((req, res) => {
  const g = find('games', req.params.id, 'Jogo');
  if (!req.files || !req.files.length) fail(400, 'Nenhuma imagem válida enviada');
  const x = num(req.body.x, 40);
  const y = num(req.body.y, 40);
  const ins = db.prepare("INSERT INTO board_items (game_id, type, x, y, w, z, text, filename) VALUES (?, 'image', ?, ?, ?, ?, '', ?)");
  const items = req.files.map((f, i) => {
    // Várias imagens soltas de uma vez ficam lado a lado.
    const { lastInsertRowid } = ins.run(g.id, x + i * 280, y + (i % 2) * 30, 260, nextZ(g.id), f.filename);
    return find('board_items', lastInsertRowid, 'Item');
  });
  if (!g.cover) run('UPDATE games SET cover = ? WHERE id = ?', items[0].filename, g.id);
  touch(g.id);
  res.status(201);
  return items;
}));

app.patch('/api/board/:id', h((req) => {
  const it = find('board_items', req.params.id, 'Item');
  const b = req.body;
  run('UPDATE board_items SET x = ?, y = ?, w = ?, h = ?, z = ?, text = ?, color = ? WHERE id = ?',
    num(b.x, it.x), num(b.y, it.y), Math.max(80, num(b.w, it.w)), Math.max(0, num(b.h, it.h)),
    b.z === 'top' ? nextZ(it.game_id) : num(b.z, it.z),
    str(b.text, it.text),
    NOTE_COLORS.includes(b.color) ? b.color : it.color,
    it.id,
  );
  touch(it.game_id);
  return find('board_items', it.id, 'Item');
}));

app.delete('/api/board/:id', h((req) => {
  const it = one('SELECT * FROM board_items WHERE id = ?', req.params.id);
  if (it) {
    run('DELETE FROM board_items WHERE id = ?', it.id);
    if (it.filename) {
      run('UPDATE games SET cover = NULL WHERE id = ? AND cover = ?', it.game_id, it.filename);
      removeIfUnused(it.filename);
    }
    touch(it.game_id);
  }
  return { ok: true };
}));

// --- Personagens -------------------------------------------------------

function parseAttributes(list) {
  if (!Array.isArray(list)) return '[]';
  const clean = list
    .map((a) => ({ key: str(a?.key).trim().slice(0, 80), value: str(a?.value).slice(0, 2000) }))
    .filter((a) => a.key || a.value);
  return JSON.stringify(clean);
}

function character(id) {
  const c = find('characters', id, 'Personagem');
  return { ...c, attributes: JSON.parse(c.attributes || '[]') };
}

app.get('/api/games/:id/characters', h((req) => {
  const g = find('games', req.params.id, 'Jogo');
  return all('SELECT * FROM characters WHERE game_id = ? ORDER BY position, id', g.id)
    .map((c) => ({ ...c, attributes: JSON.parse(c.attributes || '[]') }));
}));

app.post('/api/games/:id/characters', h((req, res) => {
  const g = find('games', req.params.id, 'Jogo');
  const name = str(req.body.name).trim() || 'Sem nome';
  const { n } = one('SELECT COUNT(*) AS n FROM characters WHERE game_id = ?', g.id);
  const { lastInsertRowid } = run('INSERT INTO characters (game_id, name, role, position) VALUES (?, ?, ?, ?)',
    g.id, name, ROLES.includes(req.body.role) ? req.body.role : '', n);
  touch(g.id);
  res.status(201);
  return character(lastInsertRowid);
}));

app.get('/api/characters/:id', h((req) => character(req.params.id)));

app.patch('/api/characters/:id', h((req) => {
  const c = find('characters', req.params.id, 'Personagem');
  const b = req.body;
  run(`UPDATE characters SET name = ?, role = ?, stage = ?, description = ?, attributes = ?, updated_at = datetime('now') WHERE id = ?`,
    str(b.name, c.name).trim() || c.name,
    ROLES.includes(b.role) ? b.role : c.role,
    STAGES.includes(b.stage) ? b.stage : c.stage,
    str(b.description, c.description),
    b.attributes !== undefined ? parseAttributes(b.attributes) : c.attributes,
    c.id,
  );
  touch(c.game_id);
  return character(c.id);
}));

// Troca um arquivo (foto ou modelo) do personagem e apaga o antigo.
function setCharacterFile(c, field, filename, originalName) {
  const old = c[field];
  if (field === 'model') run("UPDATE characters SET model = ?, model_name = ?, updated_at = datetime('now') WHERE id = ?", filename, originalName || '', c.id);
  else run("UPDATE characters SET photo = ?, updated_at = datetime('now') WHERE id = ?", filename, c.id);
  removeIfUnused(old);
  touch(c.game_id);
  return character(c.id);
}

app.post('/api/characters/:id/photo', upload.single('file'), h((req) => {
  const c = find('characters', req.params.id, 'Personagem');
  if (!req.file) fail(400, 'Envie uma imagem (PNG, JPG, GIF, WebP)');
  return setCharacterFile(c, 'photo', req.file.filename);
}));

app.delete('/api/characters/:id/photo', h((req) => setCharacterFile(find('characters', req.params.id, 'Personagem'), 'photo', null)));

app.post('/api/characters/:id/model', uploadModel.single('file'), h((req) => {
  const c = find('characters', req.params.id, 'Personagem');
  if (!req.file) fail(400, `Formato não suportado. Use: ${MODEL_EXTS.join(', ')}`);
  return setCharacterFile(c, 'model', req.file.filename, req.file.originalname);
}));

app.delete('/api/characters/:id/model', h((req) => setCharacterFile(find('characters', req.params.id, 'Personagem'), 'model', null)));

app.delete('/api/characters/:id', h((req) => {
  const c = one('SELECT * FROM characters WHERE id = ?', req.params.id);
  if (c) {
    run('DELETE FROM characters WHERE id = ?', c.id);
    removeIfUnused(c.photo);
    removeIfUnused(c.model);
    touch(c.game_id);
  }
  return { ok: true };
}));

// --- Links -------------------------------------------------------------

// Só http(s); sem esquema, assume https.
function cleanUrl(v) {
  let raw = str(v).trim();
  if (raw && !/^[a-z][a-z0-9+.-]*:/i.test(raw)) raw = `https://${raw}`;
  let url;
  try { url = new URL(raw); } catch { fail(400, 'Link inválido'); }
  if (!['http:', 'https:'].includes(url.protocol)) fail(400, 'Use um link http ou https');
  return url.href;
}

app.get('/api/games/:id/links', h((req) => {
  const g = find('games', req.params.id, 'Jogo');
  return all('SELECT * FROM links WHERE game_id = ? ORDER BY position, id', g.id);
}));

app.post('/api/games/:id/links', h((req, res) => {
  const g = find('games', req.params.id, 'Jogo');
  const url = cleanUrl(req.body.url);
  const { n } = one('SELECT COUNT(*) AS n FROM links WHERE game_id = ?', g.id);
  const { lastInsertRowid } = run('INSERT INTO links (game_id, title, url, position) VALUES (?, ?, ?, ?)', g.id, str(req.body.title).trim().slice(0, 120), url, n);
  touch(g.id);
  res.status(201);
  return find('links', lastInsertRowid, 'Link');
}));

app.patch('/api/links/:id', h((req) => {
  const l = find('links', req.params.id, 'Link');
  run('UPDATE links SET title = ?, url = ? WHERE id = ?',
    req.body.title !== undefined ? str(req.body.title).trim().slice(0, 120) : l.title,
    req.body.url !== undefined ? cleanUrl(req.body.url) : l.url,
    l.id,
  );
  if (req.body.position !== undefined) placeAt('links', 'game_id', l.game_id, l.id, req.body.position);
  touch(l.game_id);
  return find('links', l.id, 'Link');
}));

app.delete('/api/links/:id', h((req) => {
  const l = one('SELECT * FROM links WHERE id = ?', req.params.id);
  if (l) {
    run('DELETE FROM links WHERE id = ?', l.id);
    touch(l.game_id);
  }
  return { ok: true };
}));

// --- Bloco de notas (ideias avulsas) -------------------------------------

app.get('/api/games/:id/ideas', h((req) => {
  const g = find('games', req.params.id, 'Jogo');
  return all('SELECT * FROM ideas WHERE game_id = ? ORDER BY created_at DESC, id DESC', g.id);
}));

app.post('/api/games/:id/ideas', h((req, res) => {
  const g = find('games', req.params.id, 'Jogo');
  const body = str(req.body.body).trim();
  if (!body) fail(400, 'Ideia vazia');
  const { lastInsertRowid } = run('INSERT INTO ideas (game_id, body) VALUES (?, ?)', g.id, body);
  touch(g.id);
  res.status(201);
  return find('ideas', lastInsertRowid, 'Ideia');
}));

app.patch('/api/ideas/:id', h((req) => {
  const idea = find('ideas', req.params.id, 'Ideia');
  const body = str(req.body.body, idea.body).trim();
  if (!body) fail(400, 'Ideia vazia');
  run("UPDATE ideas SET body = ?, updated_at = datetime('now') WHERE id = ?", body, idea.id);
  touch(idea.game_id);
  return find('ideas', idea.id, 'Ideia');
}));

// Vira um card (etiqueta "ideia") na primeira coluna do kanban e sai do bloco de notas.
app.post('/api/ideas/:id/kanban', h((req, res) => {
  const idea = find('ideas', req.params.id, 'Ideia');
  const col = one('SELECT * FROM columns WHERE game_id = ? ORDER BY position, id LIMIT 1', idea.game_id);
  if (!col) fail(400, 'O kanban não tem colunas');
  const [first, ...rest] = idea.body.split('\n');
  const title = first.trim().slice(0, 200) || 'Ideia';
  const description = [first.trim().length > 200 ? first.trim() : '', ...rest].join('\n').trim();
  const { n } = one('SELECT COUNT(*) AS n FROM cards WHERE column_id = ?', col.id);
  db.exec('BEGIN');
  try {
    run("INSERT INTO cards (game_id, column_id, title, description, label, position) VALUES (?, ?, ?, ?, 'ideia', ?)", idea.game_id, col.id, title, description, n);
    run('DELETE FROM ideas WHERE id = ?', idea.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  touch(idea.game_id);
  res.status(201);
  return { column: col.title };
}));

app.delete('/api/ideas/:id', h((req) => {
  const idea = one('SELECT * FROM ideas WHERE id = ?', req.params.id);
  if (idea) {
    run('DELETE FROM ideas WHERE id = ?', idea.id);
    touch(idea.game_id);
  }
  return { ok: true };
}));

// --- Diário ------------------------------------------------------------

app.get('/api/games/:id/notes', h((req) => {
  const g = find('games', req.params.id, 'Jogo');
  return all('SELECT * FROM notes WHERE game_id = ? ORDER BY created_at DESC, id DESC', g.id);
}));

app.post('/api/games/:id/notes', h((req, res) => {
  const g = find('games', req.params.id, 'Jogo');
  const body = str(req.body.body).trim();
  if (!body) fail(400, 'Comentário vazio');
  const { lastInsertRowid } = run('INSERT INTO notes (game_id, body) VALUES (?, ?)', g.id, body);
  touch(g.id);
  res.status(201);
  return find('notes', lastInsertRowid, 'Comentário');
}));

app.delete('/api/notes/:id', h((req) => {
  run('DELETE FROM notes WHERE id = ?', req.params.id);
  return { ok: true };
}));

app.use((err, req, res, _next) => {
  (req.files || []).forEach((f) => removeFile(f.filename));
  res.status(err.status || 400).json({ error: err.message });
});

app.listen(PORT, HOST, () => {
  console.log(`GameDev+ rodando em http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
});
