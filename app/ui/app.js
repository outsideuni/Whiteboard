'use strict';
/* Whiteboard – interface.
   A board is { id, name, view:{x,y,z}, els:[…] }. The order in els is the layer (back → front).
   k is the scale of an element: what is added while zoomed far out is still readable. */

const $ = s => document.querySelector(s);
const view = $('#view'), world = $('#world'), over = $('#over'), bar = $('#bar');
const COLORS = [['ink', 'Neutral'], ['gelb', 'Yellow'], ['rot', 'Red'], ['gruen', 'Green'], ['blau', 'Blue'], ['violett', 'Purple']];
const TOOLS = [
  ['select', 'Select', '<path d="m5 3 11 7-5 1.200L8.500 16z"/>'],
  ['note', 'Note', '<path d="M3.500 3.500h13v8l-5 5h-8zM11.500 16.500v-5h5"/>'],
  ['text', 'Text', '<path d="M4.500 6V4h11v2M10 4v12M7.500 16h5"/>'],
  ['todo', 'List', '<path d="m3 5.500 1.500 1.500L7 4M3 13.500 4.500 15 7 12M10 6h7M10 14h7"/>'],
  ['pin', 'Number', '<circle cx="10" cy="10" r="7"/><path d="M8.500 8 10.500 6.500v7"/>'],
  ['arrow', 'Arrow', '<path d="M4 16 16 4M9 4h7v7"/>'],
  ['rect', 'Frame', '<rect x="3" y="4.500" width="14" height="11" rx="1"/>'],
  ['pen', 'Pen', '<path d="m3.500 16.500 1-4L13 4l3 3-8.500 8.500zM11 6l3 3"/>'],
  ['hl', 'Marker', '<path d="m7 11 6-7 4 3.500-6 7H8zM7 11l-1 2.500 2 1M3 17.500h9"/>'],
  ['image', 'Picture', '<rect x="3" y="4" width="14" height="12" rx="1"/><circle cx="7" cy="8" r="1.300"/><path d="m3.500 15 4.500-4 3 2.500 3-3 3 3"/>']
];
const SCALED = ['note', 'text', 'todo', 'pin'];
const EDITABLE = SCALED;
const CARDS = ['note', 'todo'];   // can hold pictures (el.imgs = [{src, w, h, t}], t = text below the picture)

let board = null, els = [], v = { x: 0, y: 0, z: 1 };
let sel = new Set(), tool = 'select', editing = null, gesture = null, space = false;
let undo = [], redo = [], last = '[]';
let saveTimer = 0, dirty = false, switching = false;
const nodes = new Map();
const lastColor = { note: 'gelb', text: 'ink', todo: 'blau', pin: 'rot', arrow: 'rot', rect: 'rot', pen: 'rot', hl: 'gelb', ...readPref('farben', {}) };

function readPref(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }
function writePref(k, val) { localStorage.setItem(k, JSON.stringify(val)); }
const uid = () => crypto.randomUUID().slice(0, 13);
const byId = id => els.find(e => e.id === id);
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const chosen = () => els.filter(e => sel.has(e.id));

/* ---------- Drawing ---------- */

function field(f, text, ph, cls = '') {
  const d = document.createElement('div');
  d.className = 'f ' + cls; d.dataset.f = f; d.dataset.ph = ph; d.textContent = text || '';
  return d;
}
function smooth(p) {
  if (p.length < 2) return `M${p[0][0]} ${p[0][1]}h.01`;
  let d = `M${p[0][0]} ${p[0][1]}`;
  for (let i = 1; i < p.length - 1; i++) d += `Q${p[i][0]} ${p[i][1]} ${(p[i][0] + p[i + 1][0]) / 2} ${(p[i][1] + p[i + 1][1]) / 2}`;
  const e = p[p.length - 1];
  return d + `L${e[0]} ${e[1]}`;
}
function svgPath(d, sw) {
  return `<svg xmlns="http://www.w3.org/2000/svg"><path class="hit" d="${d}" stroke-width="${sw + 14 / v.z}"/><path class="ln" d="${d}" stroke-width="${sw}"/></svg>`;
}

const imgUrl = src => `wb://app/boards/${board.id}/${src}`;
/* Pictures inside a card: at most as wide as the card, with room to write below each one. */
function drawInner(el, n) {
  (el.imgs || []).forEach((im, i) => {
    const d = document.createElement('div'), img = new Image(), b = document.createElement('button');
    d.className = 'in'; d.style.width = im.w + 'px'; d.style.aspectRatio = im.w + '/' + im.h;
    img.draggable = false; img.alt = ''; img.onerror = () => d.classList.add('missing'); img.src = imgUrl(im.src);
    b.className = 'out'; b.dataset.act = 'out:' + i; b.tabIndex = -1; b.textContent = tr('Take out');
    d.append(img, b); n.append(d, field('after:' + i, im.t, tr('Keep writing here …'), 'after' + (i === el.imgs.length - 1 ? ' end' : '')));
  });
}

function draw(el) {
  let n = nodes.get(el.id);
  if (!n) { n = document.createElement('div'); n.dataset.id = el.id; nodes.set(el.id, n); world.append(n); }
  const edit = editing === el.id;
  n.className = `el ${el.type} c-${el.c || 'ink'}` + (el.done ? ' done' : '') + (el.hl ? ' hl' : '') + (edit ? ' edit' : '');
  if (el.type === 'image') {
    let img = n.firstChild;
    if (!img) {
      img = new Image(); img.draggable = false; img.alt = '';
      img.onerror = () => { n.dataset.missing = tr('Picture missing'); n.classList.add('missing'); img.style.visibility = 'hidden'; };
      n.append(img);
    }
    const src = imgUrl(el.src);
    if (img.src !== src) img.src = src;
  } else if (el.type === 'note') n.replaceChildren(field('text', el.text, tr('Note …')));
  else if (el.type === 'text') n.replaceChildren(field('text', el.text, tr('Text …')));
  else if (el.type === 'pin') {
    const b = document.createElement('div');
    b.className = 'num'; b.textContent = el.done ? '✓' : el.n;
    n.replaceChildren(b, field('text', el.text, tr('What should change?')));
    n.classList.toggle('blank', !el.text);
  } else if (el.type === 'todo') {
    n.replaceChildren(field('title', el.title, tr('Title …'), 'title'));
    el.items.forEach((it, i) => {
      const r = document.createElement('div'), cb = document.createElement('button');
      r.className = 'row' + (it.d ? ' on' : '');
      cb.className = 'cb'; cb.dataset.act = 'check:' + i; cb.tabIndex = -1;
      cb.setAttribute('role', 'checkbox'); cb.setAttribute('aria-checked', !!it.d);
      r.append(cb, field('item:' + i, it.t, tr('Task …'))); n.append(r);
    });
    const add = document.createElement('button');
    add.className = 'add'; add.dataset.act = 'add'; add.tabIndex = -1; add.textContent = tr('Add item');
    n.append(add);
  }
  if (CARDS.includes(el.type)) drawInner(el, n);
  if (edit) n.querySelectorAll('.f').forEach(f => { f.contentEditable = 'plaintext-only'; });
  place(el);
}

function place(el) {
  const n = nodes.get(el.id), k = el.k || 1;
  n.style.transform = `translate(${el.x}px,${el.y}px)` + (k !== 1 ? ` scale(${k})` : '');
  if (el.type === 'image') { n.style.width = el.w + 'px'; n.style.height = el.h + 'px'; }
  else if (el.type === 'note') { n.style.width = el.w + 'px'; n.style.minHeight = el.h + 'px'; }
  else if (el.type === 'todo') n.style.width = el.w + 'px';
  else if (el.type === 'text') n.style.width = el.w ? el.w + 'px' : '';
  else if (el.type === 'rect') {
    n.innerHTML = svgPath(`M0 0H${el.w}V${el.h}H0Z`, el.sw);
  } else if (el.type === 'pen') n.innerHTML = svgPath(smooth(el.pts), el.sw);
  else if (el.type === 'arrow') {
    const a = Math.atan2(el.dy, el.dx), len = Math.hypot(el.dx, el.dy), h = Math.min(el.sw * 5, len * .6);
    const p = s => `${el.dx - h * Math.cos(a + s)} ${el.dy - h * Math.sin(a + s)}`;
    n.innerHTML = svgPath(`M0 0L${el.dx} ${el.dy}M${p(.5)}L${el.dx} ${el.dy}L${p(-.5)}`, el.sw);
  }
}

function bounds(el) {
  if (el.type === 'arrow') return { x: el.x + Math.min(0, el.dx), y: el.y + Math.min(0, el.dy), w: Math.abs(el.dx), h: Math.abs(el.dy) };
  if (el.type === 'image' || el.type === 'rect' || el.type === 'pen') return { x: el.x, y: el.y, w: el.w, h: el.h };
  const n = nodes.get(el.id), k = el.k || 1;
  return { x: el.x, y: el.y, w: n.offsetWidth * k, h: n.offsetHeight * k };
}
function union(list) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const e of list) { const r = bounds(e); a = Math.min(a, r.x); b = Math.min(b, r.y); c = Math.max(c, r.x + r.w); d = Math.max(d, r.y + r.h); }
  return { x: a, y: b, w: c - a, h: d - b };
}

function renderAll() {
  const live = new Set(els.map(e => e.id));
  for (const [id, n] of nodes) if (!live.has(id)) { n.remove(); nodes.delete(id); }
  els.forEach((e, i) => { draw(e); nodes.get(e.id).style.zIndex = i; });
  sel = new Set([...sel].filter(id => live.has(id)));
  chrome();
}

function applyView() {
  world.style.transform = `translate(${v.x}px,${v.y}px) scale(${v.z})`;
  let g = 28 * v.z; while (g < 16) g *= 4; while (g > 90) g /= 4;
  view.style.backgroundSize = `${g}px ${g}px`;
  view.style.backgroundPosition = `${v.x}px ${v.y}px`;
  $('#zVal').textContent = Math.round(v.z * 100) + ' %';
  chrome();
}

/* Selection frame, handles, toolbar, button states */
function chrome() {
  over.replaceChildren();
  const list = chosen();
  for (const e of list) {
    const r = bounds(e), pad = e.type === 'arrow' || e.type === 'pen' ? 6 : 2;
    if (e.type !== 'arrow' || list.length > 1) box('sel', r.x * v.z + v.x - pad, r.y * v.z + v.y - pad, r.w * v.z + 2 * pad, r.h * v.z + 2 * pad);
  }
  if (list.length === 1 && tool === 'select') {
    const e = list[0], r = bounds(e);
    const hs = { image: ['nw', 'ne', 'sw', 'se'], rect: ['nw', 'ne', 'sw', 'se'], pen: ['nw', 'ne', 'sw', 'se'], note: ['se', 'e'], todo: ['e'], text: ['e', 'se'], pin: [], arrow: ['a', 'b'] }[e.type];
    for (const h of hs) {
      let x, y;
      if (h === 'a') { x = e.x; y = e.y; } else if (h === 'b') { x = e.x + e.dx; y = e.y + e.dy; }
      else { x = r.x + (h.includes('w') ? 0 : r.w); y = h === 'e' ? r.y + r.h / 2 : r.y + (h.includes('n') ? 0 : r.h); }
      const d = box('h' + (e.type === 'arrow' ? ' round' : ''), x * v.z + v.x, y * v.z + v.y);
      d.dataset.h = h;
    }
  }
  if (gesture?.marq) { const m = gesture.marq; box('marq', m.x, m.y, m.w, m.h); }
  $('#empty').hidden = els.length > 0 || !!gesture;
  $('#undo').disabled = !undo.length; $('#redo').disabled = !redo.length;
  drawBar(list);
}
function box(cls, x, y, w, h) {
  const d = document.createElement('div');
  d.className = cls; d.style.left = x + 'px'; d.style.top = y + 'px';
  if (w !== undefined) { d.style.width = w + 'px'; d.style.height = h + 'px'; }
  over.append(d); return d;
}

let barKey = '';
function drawBar(list) {
  const toolColor = tool in lastColor && !list.length;
  if (gesture || (!list.length && !toolColor)) { bar.hidden = true; barKey = ''; return; }
  const colorable = list.filter(e => e.type !== 'image');
  const cur = toolColor ? lastColor[tool] : colorable.length && colorable.every(e => e.c === colorable[0].c) ? colorable[0].c : '';
  const asNote = toolColor ? tool === 'note' : colorable.length && colorable.every(e => e.type === 'note');
  const scaled = list.length && list.every(e => SCALED.includes(e.type));
  const pins = list.length && list.every(e => e.type === 'pin');
  const done = pins && list.every(e => e.done);
  const key = JSON.stringify([toolColor, tool, colorable.length > 0, cur, asNote, scaled, pins, done, list.length > 0]);
  if (key !== barKey) {
    barKey = key;
    let h = '';
    if (pins) h += `<button data-b="done">${tr(done ? 'Not done' : 'Done')}</button><i></i>`;
    if (toolColor || colorable.length) {
      h += COLORS.map(([c, name]) => `<button class="sw" data-c="${c}" aria-pressed="${c === cur}" aria-label="${tr(name)}" title="${tr(name)}" style="--sw:var(--${asNote ? 'n' : 's'}-${c})"></button>`).join('');
    }
    if (list.length) {
      if (colorable.length) h += '<i></i>';
      if (scaled) h += `<button data-b="small" title="${tr('Smaller')}">A−</button><button data-b="big" title="${tr('Bigger')}">A+</button><i></i>`;
      h += `<button data-b="front" title="${tr('Bring to front')}">${tr('Front')}</button><button data-b="back" title="${tr('Send to back')}">${tr('Back')}</button><i></i>`
        + `<button data-b="dup" title="${tr('Ctrl+D')}">${tr('Duplicate')}</button><button data-b="del" title="${tr('Del')}">${tr('Delete')}</button>`;
    }
    bar.innerHTML = h;
  }
  bar.hidden = false;
  const bw = bar.offsetWidth, bh = bar.offsetHeight;
  if (toolColor) { bar.style.left = (innerWidth - bw) / 2 + 'px'; bar.style.top = '56px'; return; }
  const r = union(list), top = r.y * v.z + v.y + 44, bottom = top + r.h * v.z;
  let y = top - bh - 14;
  if (y < 52) y = bottom + 14 + bh < innerHeight ? bottom + 14 : 52;
  bar.style.top = clamp(y, 52, innerHeight - bh - 8) + 'px';
  bar.style.left = clamp((r.x + r.w / 2) * v.z + v.x - bw / 2, 92, Math.max(92, innerWidth - bw - 12)) + 'px';
}

/* ---------- History and saving ---------- */

function commit() {
  const s = JSON.stringify(els);
  if (s === last) return;
  undo.push(last); if (undo.length > 150) undo.shift();
  redo = []; last = s; touch(); chrome();
}
function step(from, to) {
  if (editing) endEdit();
  if (!from.length) return;
  to.push(last); last = from.pop(); els = JSON.parse(last);
  renderAll(); touch();
}
function snapshot() { return { id: board.id, name: board.name, view: v, els }; }
function touch() { dirty = true; clearTimeout(saveTimer); saveTimer = setTimeout(save, 400); }
async function save() {
  clearTimeout(saveTimer);
  if (!board || !dirty) return true;
  dirty = false;
  const st = $('#status');
  try {
    await wb.write(snapshot());
    st.textContent = tr('Saved'); st.className = '';
    return true;
  } catch {
    dirty = true; st.textContent = tr('Saving failed, trying again'); st.className = 'bad';
    saveTimer = setTimeout(save, 4000);
    return false;
  }
}
addEventListener('beforeunload', () => { if (editing) endEdit(); if (board && dirty) wb.writeSync(snapshot()); });

/* ---------- Boards ---------- */

function openBoard(b) {
  drop(); editing = null; gesture = null; space = false; sel.clear(); view.scrollTo(0, 0);
  for (const n of nodes.values()) n.remove(); nodes.clear();
  board = { id: b.id, name: b.name }; els = b.els; v = b.view;
  if (!v || ![v.x, v.y, v.z].every(Number.isFinite) || v.z <= 0) v = { x: innerWidth / 2, y: innerHeight / 2 - 22, z: 1 };
  undo = []; redo = []; last = JSON.stringify(els); dirty = false;
  $('#boardName').textContent = b.name; document.title = b.name + ' – Whiteboard'; $('#status').textContent = '';
  writePref('board', b.id);
  setTool('select'); renderAll(); applyView(); cursor(); view.focus({ preventScroll: true });
}
async function newBoard(name) {
  const b = { id: uid(), name, view: { x: innerWidth / 2, y: innerHeight / 2 - 22, z: 1 }, els: [] };
  await wb.write(b); openBoard(b);
}
async function switchTo(fn) {
  if (switching) return; switching = true; drop();
  try {
    if (editing) endEdit();
    if (!await save()) { toast(tr('The current board could not be saved.')); return; }
    await fn();
  } finally { switching = false; }
}
async function fillBoards() {
  await save();
  const list = await wb.list(), box = $('#boardList');
  $('#rename').value = board.name;
  box.replaceChildren(...list.map(b => {
    const r = document.createElement('div'); r.className = 'brow' + (b.id === board.id ? ' cur' : '');
    const o = document.createElement('button'), t = document.createElement('b'), s = document.createElement('small'), d = document.createElement('button');
    o.className = 'open'; t.textContent = b.name;
    s.textContent = (b.changed ? new Date(b.changed).toLocaleString(german ? 'de-DE' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' · ' : '') + (b.count === 1 ? tr('1 item') : tr('{} items', b.count));
    o.append(t, s);
    o.onclick = () => { closePops(); if (b.id !== board.id) switchTo(async () => { const x = await wb.read(b.id); x ? openBoard(x) : toast(tr('This board cannot be opened.')); }); };
    d.className = 'del'; d.title = tr('Delete board'); d.setAttribute('aria-label', tr('Delete {}', b.name));
    d.innerHTML = '<svg viewBox="0 0 20 20"><path d="M4 6h12M8 6V4h4v2M5.500 6l.7 10h7.600l.7-10"/></svg>';
    d.onclick = () => removeBoard(b);
    r.append(o, d); return r;
  }));
}
async function removeBoard(b) {
  try {
    if (!await wb.trash(b.id, b.name)) return;
  } catch { toast(tr('The board could not be deleted.')); return; }
  if (b.id === board.id) {
    clearTimeout(saveTimer); dirty = false;
    const rest = await wb.list(), next = rest[0] && await wb.read(rest[0].id);
    next ? openBoard(next) : await newBoard(tr('My board'));
  }
  fillBoards();
}

/* ---------- Editing text ---------- */

/* f = field, start = put the caret at the beginning instead of the end. Without f, writing continues at the bottom of the card. */
function startEdit(el, f, start) {
  if (!f && el.type === 'note' && el.imgs?.length) f = 'after:' + (el.imgs.length - 1);
  if (editing && editing !== el.id) endEdit();
  editing = el.id; sel = new Set([el.id]);
  draw(el); chrome();
  const n = nodes.get(el.id), t = (f && n.querySelector(`[data-f="${f}"]`)) || n.querySelector('.f');
  t.focus(); caret(t, start);
}
function caret(t, start) {
  const r = document.createRange(); r.selectNodeContents(t); r.collapse(!!start);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
}
/* Text before and after the caret (or another position) in a field. */
function around(f, node, off) {
  const r = document.createRange(); r.selectNodeContents(f); r.setEnd(node, off);
  const all = plain(f), n = plain(r.cloneContents()).length;
  return [all.slice(0, n), all.slice(n)];
}
const plain = n => n.nodeType === 3 ? n.data.replace(/\r/g, '') : n.nodeName === 'BR' ? '\n' : [...n.childNodes].map(plain).join('');
function readFields(el) {
  for (const f of nodes.get(el.id).querySelectorAll('.f')) {
    const t = f.innerText.replace(/\r/g, '').replace(/\n$/, ''), [k, i] = f.dataset.f.split(':');
    if (!t && f.innerHTML) f.replaceChildren();
    if (k === 'item') el.items[i].t = t;
    else if (k === 'after') { if (t || el.imgs[i].t) el.imgs[i].t = t; }
    else el[k] = t;
  }
}
function endEdit() {
  const el = byId(editing); editing = null;
  if (el) {
    readFields(el);
    if (el.type === 'text' && !el.text.trim()) { els = els.filter(e => e !== el); renderAll(); }
    else {
      if (el.type === 'todo') { const full = el.items.filter(i => i.t.trim()); el.items = full.length ? full : [{ t: '', d: 0 }]; }
      draw(el);
    }
  }
  getSelection().removeAllRanges(); view.focus({ preventScroll: true });
  commit(); chrome();
}
world.addEventListener('input', () => { const el = byId(editing); if (el) { readFields(el); touch(); chrome(); } });
world.addEventListener('focusout', () => {
  const id = editing;
  setTimeout(() => { if (editing && editing === id && !nodes.get(id)?.contains(document.activeElement)) endEdit(); });
});
world.addEventListener('keydown', e => {
  const el = byId(editing), f = e.target.dataset?.f;
  if (!el || !f) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endEdit(); return; }
  if (hop(e)) return;
  if (el.type !== 'todo' || f.startsWith('after')) return;
  const i = f === 'title' ? -1 : +f.split(':')[1];
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault(); readFields(el);
    if (i >= 0 || !el.items.length) { if (i >= 0 && !el.items[i].t) return endEdit(); el.items.splice(i + 1, 0, { t: '', d: 0 }); }
    startEdit(el, 'item:' + (i + 1));
  } else if (e.key === 'Backspace' && i >= 0 && el.items.length > 1 && !e.target.innerText.trim()) {
    e.preventDefault(); readFields(el); el.items.splice(i, 1);
    startEdit(el, i ? 'item:' + (i - 1) : 'title');
  } else if (e.key === 'ArrowDown' && i < el.items.length - 1) { e.preventDefault(); readFields(el); startEdit(el, 'item:' + (i + 1)); }
  else if (e.key === 'ArrowUp' && i >= 0) { e.preventDefault(); readFields(el); startEdit(el, i ? 'item:' + (i - 1) : 'title'); }
});

/* Arrow keys jump across a picture into the text above or below it. */
function hop(e) {
  const down = e.key === 'ArrowDown' || e.key === 'ArrowRight', up = e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'Backspace';
  const s = getSelection(), f = e.target;
  if (!(down || up) || e.shiftKey || e.ctrlKey || e.altKey || !s.isCollapsed || !s.rangeCount) return false;
  const all = [...f.closest('.el').querySelectorAll('.f')], to = all[all.indexOf(f) + (down ? 1 : -1)];
  if (!to || !(down ? to : f).dataset.f.startsWith('after')) return false;
  const [a, b] = around(f, s.focusNode, s.focusOffset);
  if (down ? b.replace(/\n$/, '') : a) return false;
  e.preventDefault(); to.focus(); caret(to, down); return true;
}

/* ---------- Adding elements ---------- */

const nextPin = () => 1 + els.reduce((m, e) => e.type === 'pin' ? Math.max(m, e.n) : m, 0);
function add(el) { els.push(el); draw(el); nodes.get(el.id).style.zIndex = els.length - 1; return el; }
function make(type, x, y, extra = {}) {
  const el = { id: uid(), type, x, y, c: lastColor[type] || 'ink', ...extra };
  if (SCALED.includes(type)) el.k = 1 / v.z;
  if (type === 'note') Object.assign(el, { w: 230, h: 130, text: '', ...extra });
  if (type === 'text') Object.assign(el, { text: '', ...extra });
  if (type === 'todo') Object.assign(el, { w: 280, title: '', items: [{ t: '', d: 0 }], ...extra });
  if (type === 'pin') Object.assign(el, { n: nextPin(), text: '', ...extra });
  return add(el);
}
const toWorld = (cx, cy) => ({ x: (cx - v.x) / v.z, y: (cy - 44 - v.y) / v.z });
const middle = () => toWorld(innerWidth / 2, (innerHeight + 44) / 2);

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/bmp': 'bmp', 'image/avif': 'avif', 'image/svg+xml': 'svg', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico' };
function measure(blob) {
  return new Promise(res => {
    const u = URL.createObjectURL(blob), i = new Image();
    i.onload = () => { URL.revokeObjectURL(u); res({ w: i.naturalWidth || 400, h: i.naturalHeight || 300 }); };
    i.onerror = () => { URL.revokeObjectURL(u); res(null); };
    i.src = u;
  });
}
/* Card below a point on the screen; skip = elements that are being dragged. */
function cardAt(cx, cy, skip = new Set()) {
  for (const n of document.elementsFromPoint(cx, cy)) {
    const id = n.closest?.('.el')?.dataset.id, el = id && byId(id);
    if (!el || skip.has(id)) continue;
    return CARDS.includes(el.type) ? el : null;
  }
  return null;
}
/* While writing, the picture goes to the caret; when dragged, between the lines where it is dropped; otherwise to the end. */
function putInCard(card, imgs, x, y) {
  const k = card.k || 1, n = nodes.get(card.id), live = editing === card.id && n.contains(document.activeElement) && document.activeElement.dataset.f;
  let f, cut = null;
  if (live) {
    readFields(card);
    const s = getSelection(); f = document.activeElement;
    if (s.rangeCount && f.contains(s.focusNode)) cut = around(f, s.focusNode, s.focusOffset);
  } else if (x !== undefined) {
    f = document.elementFromPoint(x, y)?.closest('.f');
    if (f && n.contains(f)) { cut = lineBelow(f, y); if (!cut[1].trim()) cut = null; }
  }
  const old = card.imgs || [], add = imgs.map(i => ({ src: i.src, w: i.w / k, h: i.h / k }));
  const [kind, i] = (cut && f.dataset.f || '').split(':');
  let at = old.length;
  if (kind === 'after' || (kind === 'text' && card.type === 'note')) {
    at = kind === 'text' ? 0 : +i + 1;
    const head = cut[0].replace(/\n+$/, ''), tail = cut[1].replace(/^\n+/, '').replace(/\n$/, '');
    if (kind === 'text') card.text = head; else old[i].t = head;
    if (tail) add[add.length - 1].t = tail;
  }
  card.imgs = [...old.slice(0, at), ...add, ...old.slice(at)];
  // Widen the card enough to keep the picture recognizable.
  card.w = Math.max(card.w, Math.min(460, Math.max(...card.imgs.map(i => i.w)) + 32));
  sel = new Set([card.id]);
  if (live) startEdit(card, 'after:' + (at + add.length - 1), true); else draw(card);
  commit(); chrome();
}
/* Splits the text of a field at the end of the line at screen height y. */
function lineBelow(f, y) {
  const t = plain(f), node = f.firstChild, r = document.createRange();
  if (!node || node.nodeType !== 3) return [t, ''];
  for (let p = t.indexOf('\n'); p >= 0; p = t.indexOf('\n', p + 1)) {
    r.setStart(node, p); r.setEnd(node, p + 1);
    const q = [...r.getClientRects()].pop();
    if (q && q.bottom >= y) return [t.slice(0, p), t.slice(p)];
  }
  return [t, ''];
}
function takeOut(el, i) {
  const im = el.imgs.splice(i, 1)[0], k = el.k || 1, r = bounds(el), join = (a, b) => [a, b].filter(Boolean).join('\n');
  // The text below the picture stays in the card.
  if (im.t) { if (i) el.imgs[i - 1].t = join(el.imgs[i - 1].t, im.t); else if (el.type === 'note') el.text = join(el.text, im.t); else if (el.imgs[0]) el.imgs[0].t = join(im.t, el.imgs[0].t); else el.items.push({ t: im.t, d: 0 }); }
  const n = add({ id: uid(), type: 'image', x: r.x + r.w + 24 / v.z, y: r.y, w: im.w * k, h: im.h * k, src: im.src });
  draw(el); sel = new Set([n.id]); commit(); chrome();
}
async function addImages(blobs, at, centered, card, spot) {
  if (editing && editing !== card?.id) endEdit();
  const target = board.id, bad = [], made = [];
  let x = at.x, y = at.y, rowH = 0, col = 0;
  for (const b of blobs) {
    const ext = EXT[b.type], size = ext && await measure(b);
    if (!size) { bad.push(b.name || tr('Picture')); continue; }
    let src;
    try { src = await wb.saveImage(target, ext, new Uint8Array(await b.arrayBuffer())); } catch { bad.push(b.name || tr('Picture')); continue; }
    if (board.id !== target) return;
    const f = Math.min(1, innerWidth * .6 / size.w, innerHeight * .6 / size.h) / v.z, w = size.w * f, h = size.h * f;
    if (card) { made.push({ w, h, src }); continue; }
    if (centered && blobs.length === 1) { x -= w / 2; y -= h / 2; }
    if (col === 4) { col = 0; x = at.x; y += rowH + 24 / v.z; rowH = 0; }
    made.push(add({ id: uid(), type: 'image', x, y, w, h, src }));
    x += w + 24 / v.z; rowH = Math.max(rowH, h); col++;
  }
  if (card && made.length) {
    const now = byId(card.id);   // after an undo it can be a new object
    if (now) putInCard(now, made, spot?.x, spot?.y); else for (const m of made) add({ id: uid(), type: 'image', x: at.x, y: at.y, ...m });
    commit();
  } else if (made.length) { sel = new Set(made.map(e => e.id)); setTool('select'); commit(); }
  chrome();
  if (bad.length) toast(bad.length === 1 ? tr('“{}” is not a supported picture.', bad[0]) : tr('{} files are not supported pictures.', bad.length));
}

/* Reads files, picture addresses or text from drag and drop or the clipboard. */
async function take(dt, at, centered, card, spot) {
  const own = dt.getData('application/x-whiteboard');
  if (own) return pasteOwn(own, at);
  const text = dt.getData('text/plain'), html = dt.getData('text/html'), files = [...dt.files];
  const office = centered && text.trim() && html;
  if (files.length && !office) return addImages(files, at, centered, card, spot);
  const link = dt.getData('text/uri-list').split('\n').find(l => l && !l.startsWith('#'))?.trim();
  const inHtml = html && new DOMParser().parseFromString(html, 'text/html').querySelector('img')?.getAttribute('src');
  for (const u of office ? [] : [inHtml, link]) {
    if (!u) continue;
    try {
      let blob = null;
      if (u.startsWith('data:image/')) {
        const m = /^data:(image\/[\w.+-]+);base64,(.*)$/s.exec(u);
        if (m) blob = new Blob([Uint8Array.from(atob(m[2]), c => c.charCodeAt(0))], { type: m[1] });
      } else { const r = await wb.fetchImage(u); if (r) blob = new Blob([r.bytes], { type: r.type }); }
      if (blob) return addImages([blob], at, centered, card, spot);
    } catch { /* then use it as text */ }
  }
  const t = (text || link || '').trim();
  if (t) {
    const n = make('note', at.x, at.y, { text: t });
    if (t.length > 400) n.w = 420;
    draw(n); sel = new Set([n.id]); setTool('select'); commit(); chrome();
  } else toast(tr('There is nothing here that can be pasted.'));
}

async function pasteOwn(json, at) {
  let d; try { d = JSON.parse(json); } catch { return; }
  const target = board.id, made = [];
  const list = d.els;
  if (d.board !== target) {
    for (const p of list.flatMap(e => e.type === 'image' ? [e] : e.imgs || [])) {
      try {
        const r = await fetch(`wb://app/boards/${d.board}/${p.src}`);
        if (!r.ok) continue;
        p.src = await wb.saveImage(target, p.src.split('.').pop(), new Uint8Array(await r.arrayBuffer()));
      } catch { /* picture missing: the placeholder stays visible */ }
    }
    if (board.id !== target) return;
  }
  const dx = at.x - d.box.x - d.box.w / 2, dy = at.y - d.box.y - d.box.h / 2;
  for (const e of list) {
    e.id = uid(); e.x += dx; e.y += dy; if (e.type === 'pin') e.n = nextPin();
    made.push(add(e));
  }
  sel = new Set(made.map(e => e.id)); setTool('select'); commit(); chrome();
}
function duplicate() {
  const off = 24 / v.z;
  const made = chosen().map(e => { const c = structuredClone(e); c.id = uid(); c.x += off; c.y += off; if (c.type === 'pin') c.n = nextPin(); return add(c); });
  if (made.length) { sel = new Set(made.map(e => e.id)); commit(); chrome(); }
}
function remove() {
  if (!sel.size) return;
  if (editing) editing = null;
  const n = sel.size;
  els = els.filter(e => !sel.has(e.id)); sel.clear(); renderAll(); commit(); view.focus();
  toast(n === 1 ? tr('Deleted. Ctrl+Z brings it back.') : tr('{} items deleted. Ctrl+Z brings them back.', n));
}
function order(front) {
  const move = new Set(sel);
  if (front) for (const e of chosen()) for (const r of riders(e)) move.add(r.id);
  const a = els.filter(e => move.has(e.id)), b = els.filter(e => !move.has(e.id));
  els = front ? [...b, ...a] : [...a, ...b]; renderAll(); commit();
}

/* What lies on a picture (numbers, arrows, notes …) moves and scales with it. */
function riders(img) {
  if (img.type !== 'image') return [];
  const i = bounds(img), at = els.indexOf(img);
  return els.slice(at + 1).filter(e => {
    if (sel.has(e.id)) return false;
    const r = bounds(e), cx = e.type === 'pin' ? e.x + 16 * (e.k || 1) : r.x + r.w / 2, cy = e.type === 'pin' ? e.y + 16 * (e.k || 1) : r.y + r.h / 2;
    return cx > i.x && cx < i.x + i.w && cy > i.y && cy < i.y + i.h && (e.type !== 'image' || r.w * r.h < i.w * i.h);
  });
}

/* ---------- Mouse, pen ---------- */

let tap = { t: 0, x: 0, y: 0 };
view.addEventListener('pointerdown', e => {
  closePops();
  if (gesture) { if (!e.isPrimary) return; drop(); }   // rest of a gesture whose release never arrived
  if (!document.hasFocus()) wb.focus();
  const node = e.target.closest('.el'), inEdit = node && editing === node.dataset.id;
  const pan = e.button === 1 || e.button === 2 || space;
  if (inEdit && !pan && e.target.closest('.f')) return;
  if (!inEdit && editing) endEdit();
  const act = !pan && e.button === 0 && tool === 'select' && e.target.closest('[data-act]');
  if (act && node) { e.preventDefault(); return todoAction(byId(node.dataset.id), act.dataset.act); }
  if (e.button > 2) return;
  if (inEdit) endEdit();
  e.preventDefault(); view.focus({ preventScroll: true });
  view.setPointerCapture(e.pointerId);
  const p = toWorld(e.clientX, e.clientY);
  const dbl = e.button === 0 && !pan && Date.now() - tap.t < 380 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 6;
  tap = { t: dbl || pan ? 0 : Date.now(), x: e.clientX, y: e.clientY };
  const base = { sx: e.clientX, sy: e.clientY, p, moved: false };

  if (pan) { gesture = { ...base, kind: 'pan', vx: v.x, vy: v.y }; return cursor(); }
  if (tool === 'pen' || tool === 'hl') {
    sel.clear();
    const el = add({ id: uid(), type: 'pen', x: p.x, y: p.y, w: 0, h: 0, pts: [[0, 0]], sw: (tool === 'hl' ? 18 : 3) / v.z, c: lastColor[tool], ...(tool === 'hl' ? { hl: 1 } : {}) });
    gesture = { ...base, kind: 'draw', el, raw: [[p.x, p.y]] }; return chrome();
  }
  if (tool === 'arrow' || tool === 'rect') {
    sel.clear();
    const el = add({ id: uid(), type: tool, x: p.x, y: p.y, c: lastColor[tool], sw: 3.5 / v.z, ...(tool === 'arrow' ? { dx: 0, dy: 0 } : { w: 0, h: 0 }) });
    gesture = { ...base, kind: tool, el }; return chrome();
  }
  if (tool !== 'select') { gesture = { ...base, kind: 'put' }; return; }

  const h = e.target.dataset.h;
  if (h) {
    const el = chosen()[0];
    gesture = { ...base, kind: 'size', h, el, from: structuredClone(el), box: bounds(el), kids: riders(el).map(k => ({ el: k, from: structuredClone(k), box: bounds(k) })) };
    return chrome();
  }
  if (node) {
    const id = node.dataset.id, el = byId(id);
    const pic = e.target.closest('.in'), f = (e.target.closest('.f') || pic?.nextElementSibling)?.dataset.f;
    if (dbl && EDITABLE.includes(el.type)) { gesture = { ...base, kind: 'edit', el, f }; return; }
    const was = sel.has(id);
    if (e.shiftKey || e.ctrlKey) { was ? sel.delete(id) : sel.add(id); } else if (!was) sel = new Set([id]);
    const move = new Set(chosen());
    if (!e.altKey) for (const s of [...move]) for (const r of riders(s)) move.add(r);
    gesture = { ...base, kind: 'move', id, was, below: e.target.closest('.after:empty')?.dataset.f, list: [...move].map(el => ({ el, x: el.x, y: el.y })), multi: e.shiftKey || e.ctrlKey };
    return chrome();
  }
  if (dbl) { gesture = { ...base, kind: 'put', as: 'note' }; return; }
  if (!e.shiftKey) sel.clear();
  gesture = { ...base, kind: 'marq', keep: new Set(sel) }; chrome();
});

view.addEventListener('pointermove', e => {
  const g = gesture; if (!g) return;
  // No button pressed any more: the release was missed. The browser can create a single event like this by itself.
  if (!e.buttons) { g.idle = (g.idle || 0) + 1; if (g.idle > 2) drop(); return; }
  g.idle = 0;
  if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 3) return;
  g.moved = true;
  const p = toWorld(e.clientX, e.clientY), dx = p.x - g.p.x, dy = p.y - g.p.y;
  if (g.kind === 'pan') { v.x = g.vx + e.clientX - g.sx; v.y = g.vy + e.clientY - g.sy; return applyView(); }
  if (g.kind === 'draw') {
    for (const c of e.getCoalescedEvents?.() || [e]) {
      const q = toWorld(c.clientX, c.clientY), l = g.raw[g.raw.length - 1];
      if (Math.hypot(q.x - l[0], q.y - l[1]) * v.z > 1.5) g.raw.push([q.x, q.y]);
    }
    const xs = g.raw.map(q => q[0]), ys = g.raw.map(q => q[1]);
    const x = xs.reduce((a, b) => Math.min(a, b)), y = ys.reduce((a, b) => Math.min(a, b)), r = n => Math.round(n * 100) / 100;
    Object.assign(g.el, { x, y, w: xs.reduce((a, b) => Math.max(a, b)) - x, h: ys.reduce((a, b) => Math.max(a, b)) - y, pts: g.raw.map(q => [r(q[0] - x), r(q[1] - y)]) });
    return place(g.el);
  }
  if (g.kind === 'arrow') {
    let ax = dx, ay = dy;
    if (e.shiftKey) { const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4, l = Math.hypot(dx, dy); ax = Math.cos(a) * l; ay = Math.sin(a) * l; }
    g.el.dx = ax; g.el.dy = ay; return place(g.el);
  }
  if (g.kind === 'rect') {
    let w = Math.abs(dx), h = Math.abs(dy); if (e.shiftKey) w = h = Math.max(w, h);
    Object.assign(g.el, { x: dx < 0 ? g.p.x - w : g.p.x, y: dy < 0 ? g.p.y - h : g.p.y, w, h }); return place(g.el);
  }
  if (g.kind === 'move') {
    for (const m of g.list) { m.el.x = m.x + dx; m.el.y = m.y + dy; place(m.el); }
    // Only loose pictures go into a card. Pictures with marks on them stay separate; Alt turns this off.
    const loose = !e.altKey && g.list.every(m => m.el.type === 'image');
    setTarget(g, loose ? cardAt(e.clientX, e.clientY, new Set(g.list.map(m => m.el.id))) : null);
    return chrome();
  }
  if (g.kind === 'size') { resize(g, dx, dy, e.shiftKey); return chrome(); }
  if (g.kind === 'marq') {
    g.marq = { x: Math.min(e.clientX, g.sx), y: Math.min(e.clientY, g.sy) - 44, w: Math.abs(e.clientX - g.sx), h: Math.abs(e.clientY - g.sy) };
    const m = { x: Math.min(p.x, g.p.x), y: Math.min(p.y, g.p.y), w: Math.abs(dx), h: Math.abs(dy) };
    sel = new Set(g.keep);
    for (const el of els) {
      const r = bounds(el);
      // Pictures have to be fully enclosed, for everything else touching is enough.
      const hit = el.type === 'image' ? r.x >= m.x && r.y >= m.y && r.x + r.w <= m.x + m.w && r.y + r.h <= m.y + m.h
        : r.x < m.x + m.w && r.x + r.w > m.x && r.y < m.y + m.h && r.y + r.h > m.y;
      if (hit) sel.add(el.id);
    }
    chrome();
  }
});

function resize(g, dx, dy, free) {
  const { el, from, box: b, h } = g, min = 12 / v.z, k = from.k || 1;
  if (h === 'a') { el.x = from.x + dx; el.y = from.y + dy; el.dx = from.dx - dx; el.dy = from.dy - dy; return place(el); }
  if (h === 'b') { el.dx = from.dx + dx; el.dy = from.dy + dy; return place(el); }
  if (h === 'e') { el.w = Math.max(80, (b.w + dx) / k); return place(el); }
  if (el.type === 'text') { el.k = k * Math.max(.2, (b.w + dx) / b.w); return place(el); }
  if (el.type === 'note') { el.w = Math.max(90, (b.w + dx) / k); el.h = Math.max(50, (b.h + dy) / k); return place(el); }
  let w = Math.max(min, b.w + (h.includes('w') ? -dx : dx)), hh = Math.max(min, b.h + (h.includes('n') ? -dy : dy));
  if ((el.type === 'image') !== free && b.w && b.h) { const s = Math.max(w / b.w, hh / b.h); w = b.w * s; hh = b.h * s; }
  const x = h.includes('w') ? b.x + b.w - w : b.x, y = h.includes('n') ? b.y + b.h - hh : b.y;
  const sx = b.w ? w / b.w : 1, sy = b.h ? hh / b.h : 1;
  Object.assign(el, { x, y, w, h: hh });
  if (el.type === 'pen') el.pts = from.pts.map(q => [q[0] * sx, q[1] * sy]);
  place(el);
  for (const c of g.kids) {
    const f = c.from, t = c.el;
    if (f.type === 'arrow') { t.x = x + (f.x - b.x) * sx; t.y = y + (f.y - b.y) * sy; t.dx = f.dx * sx; t.dy = f.dy * sy; }
    else if (SCALED.includes(f.type)) {
      const px = f.type === 'pin' ? 16 * f.k : c.box.w / 2, py = f.type === 'pin' ? 16 * f.k : c.box.h / 2;
      t.x = x + (f.x + px - b.x) * sx - px; t.y = y + (f.y + py - b.y) * sy - py;
    } else {
      t.x = x + (f.x - b.x) * sx; t.y = y + (f.y - b.y) * sy; t.w = f.w * sx; t.h = f.h * sy;
      if (f.pts) t.pts = f.pts.map(q => [q[0] * sx, q[1] * sy]);
    }
    place(t);
  }
}

function setTarget(g, card) {
  if (g.card === card) return;
  if (g.card) nodes.get(g.card.id)?.classList.remove('target');
  g.card = card; if (card) nodes.get(card.id).classList.add('target');
}
function finish(e) {
  const g = gesture, off = e.type !== 'pointerup'; if (!g) return;
  const card = e.type === 'pointerup' && g.card; setTarget(g, null);
  gesture = null; cursor();
  if (g.kind === 'pan') { touch(); return chrome(); }
  if (off && (g.kind === 'put' || g.kind === 'edit')) return chrome();
  if (g.kind === 'put') {
    const type = g.as || tool, k = 1 / v.z, off = { note: [115, 24], text: [4, 16], todo: [24, 24], pin: [16, 16] }[type];
    setTool('select');
    return startEdit(make(type, g.p.x - off[0] * k, g.p.y - off[1] * k));
  }
  if (g.kind === 'edit') return startEdit(g.el, g.f);
  if ((g.kind === 'arrow' || g.kind === 'rect')) {
    const s = g.kind === 'arrow' ? Math.hypot(g.el.dx, g.el.dy) : Math.max(g.el.w, g.el.h);
    if (s * v.z < 6) { els = els.filter(x => x !== g.el); renderAll(); if (!off) toast(tr('Click and drag to draw.')); return; }
    sel = new Set([g.el.id]); setTool('select');
  }
  if (g.kind === 'move' && card) {
    const imgs = g.list.map(m => m.el), ids = new Set(imgs.map(i => i.id));
    els = els.filter(x => !ids.has(x.id)); renderAll();
    return putInCard(card, imgs, e.clientX, e.clientY);
  }
  if (g.kind === 'move' && !g.moved && g.below && !g.multi && !off) return startEdit(byId(g.id), g.below);
  if (g.kind === 'move' && !g.moved && g.was && !g.multi) sel = new Set([g.id]);
  commit(); chrome();
}
view.addEventListener('pointerup', finish);
view.addEventListener('pointercancel', finish);
/* When switching to another window, the release of the mouse never arrives. Without this, the gesture
   would stay open and the board would not accept any input. */
function drop() { if (gesture) finish({ type: 'cancel' }); }
addEventListener('blur', drop);
document.addEventListener('visibilitychange', () => { if (document.hidden) drop(); });
/* After coming back, continue writing in the same place. */
addEventListener('focus', () => {
  const n = editing && nodes.get(editing);
  if (n && !n.contains(document.activeElement)) startEdit(byId(editing));
});
/* The browser scrolls the area when the caret leaves it at the bottom. Turn that into moving the board,
   otherwise everything would be offset from the mouse afterwards. */
view.addEventListener('scroll', () => {
  const x = view.scrollLeft, y = view.scrollTop; if (!x && !y) return;
  view.scrollTo(0, 0); v.x -= x; v.y -= y; applyView(); touch();
});
view.addEventListener('contextmenu', e => e.preventDefault());
view.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });

function todoAction(el, act) {
  sel = new Set([el.id]);
  if (editing === el.id) readFields(el);
  if (act === 'add') { el.items.push({ t: '', d: 0 }); return startEdit(el, 'item:' + (el.items.length - 1)); }
  const i = +act.split(':')[1];
  if (act.startsWith('out:')) { if (editing) endEdit(); return takeOut(el, i); }
  el.items[i].d = el.items[i].d ? 0 : 1;
  if (editing === el.id) return startEdit(el, 'item:' + i);
  draw(el); commit(); chrome();
}

function zoomAt(z, cx = innerWidth / 2, cy = (innerHeight + 44) / 2) {
  z = clamp(z, .05, 8); cy -= 44; if (!Number.isFinite(z + cx + cy)) return;
  v.x = cx - (cx - v.x) * z / v.z; v.y = cy - (cy - v.y) * z / v.z; v.z = z;
  applyView(); touch();
}
function fit() {
  if (!els.length) { v = { x: innerWidth / 2, y: innerHeight / 2 - 22, z: 1 }; applyView(); return touch(); }
  const r = union(els), W = innerWidth - 190, H = innerHeight - 44 - 140;
  const z = clamp(Math.min(W / Math.max(r.w, 1), H / Math.max(r.h, 1)), .05, 1);
  v = { z, x: 95 + (W - r.w * z) / 2 - r.x * z, y: 70 + (H - r.h * z) / 2 - r.y * z };
  applyView(); touch();
}
view.addEventListener('wheel', e => {
  e.preventDefault(); if (gesture && gesture.kind !== 'pan') return;
  if (e.shiftKey) { v.x -= e.deltaX || e.deltaY; applyView(); return touch(); }
  zoomAt(v.z * Math.exp(-clamp(e.deltaY, -120, 120) * (e.ctrlKey ? .01 : .0016)), e.clientX, e.clientY);
}, { passive: false });

/* ---------- Tools and buttons ---------- */

$('#tools').innerHTML = TOOLS.map(([id, name, d], i) => `<button data-t="${id}" aria-pressed="false" title="${tr(name)} (${i === 9 ? 0 : i + 1})"><svg viewBox="0 0 20 20" aria-hidden="true">${d}</svg>${tr(name)}</button>`).join('');
function cursor() { view.dataset.cur = gesture?.kind === 'pan' ? 'grabbing' : space ? 'hand' : tool !== 'select' ? 'draw' : ''; }
function setTool(t) {
  if (t === 'image') { $('#file').click(); return; }
  tool = t; if (t !== 'select') { if (editing) endEdit(); sel.clear(); }
  document.querySelectorAll('#tools button').forEach(b => b.setAttribute('aria-pressed', b.dataset.t === t));
  cursor(); chrome();
}
$('#tools').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { closePops(); setTool(b.dataset.t); b.blur(); } });
$('#file').addEventListener('change', e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) addImages(f, middle(), true); });

bar.addEventListener('mousedown', e => e.preventDefault());
bar.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.c) {
    const c = b.dataset.c, list = chosen();
    if (!list.length) lastColor[tool] = c;
    for (const el of list) if (el.type !== 'image') { el.c = c; lastColor[el.hl ? 'hl' : el.type] = c; const n = nodes.get(el.id); n.className = n.className.replace(/\bc-\w+/, 'c-' + c); }
    writePref('farben', lastColor);
    if (!editing) commit(); else touch();
    return chrome();
  }
  const a = b.dataset.b;
  if (a === 'del') return remove();
  if (editing) endEdit();
  if (a === 'dup') duplicate();
  if (a === 'front' || a === 'back') order(a === 'front');
  if (a === 'done') { const on = !chosen().every(x => x.done); for (const x of chosen()) { x.done = on; draw(x); } commit(); chrome(); }
  if (a === 'big' || a === 'small') { for (const x of chosen()) { x.k = clamp((x.k || 1) * (a === 'big' ? 1.2 : 1 / 1.2), .05, 40); place(x); } commit(); chrome(); }
});

$('#undo').onclick = () => step(undo, redo);
$('#redo').onclick = () => step(redo, undo);
$('#zIn').onclick = () => zoomAt(v.z * 1.25);
$('#zOut').onclick = () => zoomAt(v.z / 1.25);
$('#zVal').onclick = () => zoomAt(1);
$('#zFit').onclick = fit;

function setTheme(t) { document.documentElement.dataset.theme = t; writePref('design', t); wb.theme(t === 'dark'); }
$('#theme').onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');

function closePops() {
  for (const [p, b] of [['#boards', '#boardBtn'], ['#share', '#shareBtn']]) {
    if (p === '#boards' && !$(p).hidden) rename();
    $(p).hidden = true; $(b).setAttribute('aria-expanded', 'false');
  }
}
function toggle(p, b) { const open = $(p).hidden; closePops(); if (open) { $(p).hidden = false; $(b).setAttribute('aria-expanded', 'true'); } return open; }
$('#boardBtn').onclick = async () => { if (editing) endEdit(); $('#rename').value = board.name; if (toggle('#boards', '#boardBtn')) await fillBoards(); };
$('#shareBtn').onclick = () => { if (editing) endEdit(); toggle('#share', '#shareBtn'); };
function rename() {
  const n = $('#rename').value.trim();
  if (!n || n === board.name) return;
  board.name = n; $('#boardName').textContent = n; document.title = n + ' – Whiteboard'; touch();
}
// Only change the name in the row: rebuilding the list would swallow the click that is opening a board.
$('#rename').addEventListener('change', () => { rename(); const b = $('.brow.cur b'); if (b) b.textContent = board.name; });
$('#rename').addEventListener('keydown', e => { if (e.key === 'Enter') { closePops(); view.focus(); } });
$('#newBoard').onclick = () => { closePops(); switchTo(async () => {
  const names = new Set((await wb.list()).map(b => b.name)); let i = 1; while (names.has('Board ' + i)) i++;
  await newBoard('Board ' + i);
}); };

/* ---------- Sharing ---------- */

const dataUrl = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
async function toPng(list) {
  const r = union(list), pad = 32, W = r.w + 2 * pad, H = r.h + 2 * pad;
  // Scale that keeps pictures and text sharp without making the canvas too large.
  const small = Math.min(...list.map(e => e.k || 1), 1), s = Math.min(2 / small, 8000 / Math.max(W, H), Math.sqrt(4e7 / (W * H)));
  const css = await (await fetch('board.css')).text(), root = document.createElement('div');
  root.dataset.theme = document.documentElement.dataset.theme;
  root.style.cssText = `position:absolute;left:0;top:0;width:${W}px;height:${H}px;background:var(--paper);transform:scale(${s});transform-origin:0 0`;
  const st = document.createElement('style'); st.textContent = css + '.todo .add,.in .out,.f:empty::before,.after:empty{display:none}'; root.append(st);
  const inner = document.createElement('div'); inner.style.cssText = `position:absolute;left:0;top:0;transform:translate(${pad - r.x}px,${pad - r.y}px)`; root.append(inner);
  for (const e of list) {
    const n = nodes.get(e.id).cloneNode(true); n.classList.remove('edit');
    for (const img of n.querySelectorAll('img')) {
      const r = await fetch(img.src);
      if (r.ok) img.src = await dataUrl(await r.blob()); else img.remove();
    }
    inner.append(n);
  }
  const xml = new XMLSerializer().serializeToString(root), cw = Math.round(W * s), ch = Math.round(H * s);
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${cw}" height="${ch}"><foreignObject width="100%" height="100%">${xml}</foreignObject></svg>`);
  await img.decode();
  const c = document.createElement('canvas'); c.width = cw; c.height = ch;
  c.getContext('2d').drawImage(img, 0, 0);
  const blob = await new Promise(res => c.toBlob(res, 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}
const below = e => (e.imgs || []).map(i => (i.t || '').trim());
function toText(list) {
  const out = [], mark = d => d ? '[x] ' : '[ ] ', cut = t => t.trim().replace(/\n/g, '\n    ');
  const pins = list.filter(e => e.type === 'pin').sort((a, b) => a.n - b.n);
  if (pins.length) out.push(pins.map(p => `${p.n}. ${mark(p.done)}${cut(p.text) || tr('(no text)')}`).join('\n'));
  for (const t of list.filter(e => e.type === 'todo')) {
    const l = [t.title.trim(), ...t.items.filter(i => i.t.trim()).map(i => '- ' + mark(i.d) + cut(i.t)), ...below(t)].filter(Boolean);
    if (l.length) out.push(l.join('\n'));
  }
  for (const n of list.filter(e => e.type === 'note' || e.type === 'text')) {
    const t = [n.text.trim(), ...below(n)].filter(Boolean).join('\n'); if (t) out.push(t);
  }
  return out.join('\n\n');
}
$('#share').addEventListener('click', async e => {
  const a = e.target.dataset.share; if (!a) return;
  closePops();
  const list = sel.size ? chosen() : els;
  if (!list.length) return toast(tr('The board is still empty.'));
  if (a === 'text') {
    const t = toText(list); if (!t) return toast(tr('There is no text here yet.'));
    await wb.copyText(t); return toast(tr('Text copied.'));
  }
  toast(tr('Creating the picture …'));
  try {
    const png = await toPng(list);
    if (a === 'copy') toast(await wb.copyImage(png) ? tr('Picture copied.') : tr('The picture could not be copied.'));
    else { hideToast(); if (await wb.exportSave(board.name, png)) toast(tr('Picture saved.')); }
  } catch (err) { console.error(err); toast(tr('The picture could not be created.')); }
});

let toastTimer = 0;
function hideToast() { $('#toast').hidden = true; }
function toast(t) { const n = $('#toast'); n.textContent = t; n.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(hideToast, 3500); }

/* ---------- Keyboard, clipboard, drag and drop ---------- */

const typing = () => editing || /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName);
addEventListener('keydown', e => {
  if (e.key === 'Escape') { drop(); if (!$('#boards').hidden || !$('#share').hidden) { closePops(); return; } if (!typing()) { sel.clear(); setTool('select'); } return; }
  if (typing() || gesture) return;
  const k = e.key.toLowerCase();
  if (e.ctrlKey && !e.altKey) {
    if (k === 'z') { e.preventDefault(); e.shiftKey ? step(redo, undo) : step(undo, redo); }
    else if (k === 'y') { e.preventDefault(); step(redo, undo); }
    else if (k === 'd') { e.preventDefault(); duplicate(); }
    else if (k === 'a') { e.preventDefault(); setTool('select'); sel = new Set(els.map(x => x.id)); chrome(); }
    else if (k === '0') zoomAt(1);
    else if (k === '1') fit();
    else if (k === '+' || k === '=') zoomAt(v.z * 1.25);
    else if (k === '-') zoomAt(v.z / 1.25);
    return;
  }
  if (e.key === ' ') { if (document.activeElement?.tagName !== 'BUTTON') { e.preventDefault(); space = true; cursor(); } }
  else if (e.key === 'Delete' || e.key === 'Backspace') remove();
  else if (e.key === 'Enter' && sel.size === 1 && document.activeElement?.tagName !== 'BUTTON') { const el = chosen()[0]; if (EDITABLE.includes(el.type)) { e.preventDefault(); startEdit(el); } }
  else if (/^Arrow/.test(e.key) && sel.size) {
    e.preventDefault(); const d = (e.shiftKey ? 20 : 2) / v.z, move = new Set(chosen());
    for (const s of [...move]) for (const r of riders(s)) move.add(r);
    for (const el of move) { el.x += k === 'arrowleft' ? -d : k === 'arrowright' ? d : 0; el.y += k === 'arrowup' ? -d : k === 'arrowdown' ? d : 0; place(el); }
    commit(); chrome();
  } else if (/^\d$/.test(k)) setTool(TOOLS[k === '0' ? 9 : k - 1][0]);
});
addEventListener('keyup', e => { if (e.key === ' ') { space = false; cursor(); } });
addEventListener('blur', () => { space = false; cursor(); });

let mouse = null;
addEventListener('pointermove', e => { mouse = e.target.closest?.('#view') ? { x: e.clientX, y: e.clientY } : null; });
function copy(e) {
  if (typing() || !sel.size) return false;
  const list = chosen();
  e.clipboardData.setData('application/x-whiteboard', JSON.stringify({ board: board.id, box: union(list), els: list }));
  e.clipboardData.setData('text/plain', toText(list)); e.preventDefault(); return true;
}
addEventListener('copy', copy);
addEventListener('cut', e => { if (copy(e)) remove(); });
addEventListener('paste', e => {
  const d = e.clipboardData, at = mouse ? toWorld(mouse.x, mouse.y) : middle();
  if (typing()) {
    // While writing, text belongs in the field, but a picture goes into the card (or next to the element).
    const el = byId(editing);
    if (!el || !d.files.length || d.getData('text/plain').trim()) return;
    e.preventDefault();
    return void take(d, at, true, CARDS.includes(el.type) ? el : null);
  }
  e.preventDefault(); take(d, at, true, mouse && cardAt(mouse.x, mouse.y));
});

let dragDepth = 0;
addEventListener('dragenter', e => { e.preventDefault(); dragDepth++; document.body.classList.add('dropping'); });
addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('dropping'); } });
addEventListener('dragover', e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
addEventListener('drop', e => {
  e.preventDefault(); dragDepth = 0; document.body.classList.remove('dropping');
  const card = cardAt(e.clientX, e.clientY);
  if (editing && editing !== card?.id) endEdit();
  if (!document.hasFocus()) wb.focus();   // otherwise the keyboard stays with the window the drag came from
  take(e.dataTransfer, toWorld(e.clientX, Math.max(44, e.clientY)), false, card, { x: e.clientX, y: e.clientY });
});
addEventListener('resize', chrome);

/* ---------- Start ---------- */

(async () => {
  setTheme(readPref('design', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  setToolQuiet();
  const list = await wb.list(), want = readPref('board', '');
  const pick = list.find(b => b.id === want) || list[0];
  const b = pick && await wb.read(pick.id);
  b ? openBoard(b) : await newBoard(tr('My board'));
  view.focus();
})();
function setToolQuiet() { document.querySelector('#tools [data-t="select"]').setAttribute('aria-pressed', 'true'); }
