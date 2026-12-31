// Brain dump. Notes stay in this phone's storage; nothing is ever sent anywhere.
const DATA = 'braindump-db-v1';
const PASSKEY = 'braindump-passkey-v1';
const SWIPE = 70; // px of sideways travel that counts as a swipe

const $ = id => document.getElementById(id);
const app = $('app'), border = $('border'), scroller = $('scroller'), notes = $('notes'), history_ = $('history');
const field = $('field'), lock = $('lock'), message = $('message');

let db = null;               // { version, lists: [{id, created}], items: [{id, list, text, wrote, done}] }
let mode = { type: 'idle' }; // or {type:'add', list, created} or {type:'edit', item}
let unlocked = false;
let view = 'note';

/* ---------- storage ---------- */

function load() {
  const raw = localStorage.getItem(DATA);
  if (raw === null) return { version: 1, lists: [], items: [] };
  const data = JSON.parse(raw);
  if (!data || !Array.isArray(data.lists) || !Array.isArray(data.items)) throw new Error('unreadable');
  return data;
}

// Every change is written immediately. If the write fails, nothing changes on screen.
function change(edit) {
  const next = JSON.parse(JSON.stringify(db));
  edit(next);
  try {
    localStorage.setItem(DATA, JSON.stringify(next));
  } catch (e) {
    return false;
  }
  db = next;
  return true;
}

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const find = id => db.items.find(i => i.id === id);
const clean = text => text.replace(/\s*[\r\n]+\s*/g, ' ').trim();

// Saves whatever is in the field. Returns false only if storage refused it.
function commit() {
  const text = clean(field.value);
  if (mode.type === 'add') {
    if (!text) return true;
    const { list, created } = mode;
    const ok = change(d => {
      if (!d.lists.some(l => l.id === list)) d.lists.push({ id: list, created });
      d.items.push({ id: newId(), list, text, wrote: Date.now(), done: null });
    });
    if (ok) field.value = '';
    return ok;
  }
  if (mode.type === 'edit') {
    const id = mode.item;
    return change(d => {
      if (text) d.items.find(i => i.id === id).text = text;
      else d.items = d.items.filter(i => i.id !== id);
    });
  }
  return true;
}

/* ---------- drawing ---------- */

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// The field is never removed from the page (that would close the keyboard):
// everything else is rebuilt around it.
function renderNote() {
  const before = [], after = [];
  let out = before;
  const placeField = () => { out = after; };

  const lists = db.lists.slice();
  if (mode.type === 'add' && !lists.some(l => l.id === mode.list)) lists.push({ id: mode.list, created: mode.created });
  lists.reverse().sort((a, b) => b.created - a.created);

  for (const list of lists) {
    const open = db.items.filter(i => i.list === list.id && !i.done).sort((a, b) => a.wrote - b.wrote);
    const adding = mode.type === 'add' && mode.list === list.id;
    if (!open.length && !adding) continue;
    for (const item of open) {
      if (mode.type === 'edit' && mode.item === item.id) { placeField(); continue; }
      const row = el('div', 'row', item.text);
      row.dataset.item = item.id;
      swipeable(row, () => finish(item.id));
      out.push(row);
    }
    if (adding) placeField();
    const tail = el('div', 'tail');
    tail.dataset.list = list.id;
    tail.dataset.created = list.created;
    out.push(tail);
  }

  for (const node of [...notes.childNodes]) if (node !== field) node.remove();
  for (const node of before) notes.insertBefore(node, field);
  for (const node of after) notes.append(node);
  field.classList.toggle('idle', mode.type === 'idle');
  sizeField();
}

const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const dayYear = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const clock = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
function when(ms) {
  const date = new Date(ms);
  return (date.getFullYear() === new Date().getFullYear() ? day : dayYear).format(date) + ', ' + clock.format(date);
}

function renderHistory() {
  const row = item => {
    const node = el('div', item.done ? 'row done' : 'row');
    node.append(el('span', 'text', item.text),
      el('span', 'times', 'wrote ' + when(item.wrote) + (item.done ? ' · done ' + when(item.done) : '')));
    if (item.done) swipeable(node, () => restore(item.id));
    return node;
  };
  const done = db.items.filter(i => i.done).sort((a, b) => b.done - a.done);
  const open = db.items.filter(i => !i.done).sort((a, b) => b.wrote - a.wrote);
  history_.replaceChildren(...done.map(row), ...(done.length && open.length ? [el('div', 'split')] : []), ...open.map(row));
}

function render() {
  if (view === 'note') renderNote(); else renderHistory();
}

/* ---------- crossing off and restoring ---------- */

function finish(id) {
  change(d => { d.items.find(i => i.id === id).done = Date.now(); });
  render();
}
function restore(id) {
  change(d => { d.items.find(i => i.id === id).done = null; });
  render();
}

let swipedAt = 0;
function swipeable(row, action) {
  let start = null, dx = 0, sideways = false;
  const reset = () => { start = null; row.style.transition = 'transform .15s, opacity .15s'; row.style.transform = ''; row.style.opacity = ''; };
  row.addEventListener('pointerdown', e => {
    start = { x: e.clientX, y: e.clientY };
    dx = 0; sideways = false;
    row.style.transition = 'none';
  });
  row.addEventListener('pointermove', e => {
    if (!start) return;
    dx = e.clientX - start.x;
    if (!sideways) {
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(e.clientY - start.y) * 1.5) return;
      sideways = true;
      row.setPointerCapture(e.pointerId);
    }
    row.style.transform = 'translateX(' + dx + 'px)';
    row.style.opacity = Math.max(.2, 1 - Math.abs(dx) / 260);
  });
  row.addEventListener('pointerup', () => {
    if (!start) return;
    if (sideways) swipedAt = Date.now();
    if (sideways && Math.abs(dx) >= SWIPE) { start = null; action(); } else reset();
  });
  row.addEventListener('pointercancel', reset);
}

/* ---------- writing ---------- */

// Called directly from a tap, so iOS agrees to show the keyboard.
function write(next, value) {
  if (!commit()) return field.focus(); // keep the unsaved words where they are
  mode = next;
  field.value = value || '';
  render();
  field.focus({ preventScroll: true });
  field.setSelectionRange(field.value.length, field.value.length);
  reveal();
}

function newList() {
  scroller.scrollTop = 0;
  write({ type: 'add', list: newId(), created: Date.now() });
}

function sizeField() {
  if (field.classList.contains('idle')) { field.style.height = ''; return; }
  field.style.height = '44px';
  field.style.height = Math.max(44, field.scrollHeight) + 'px';
}

// Keep the field visible above the keyboard.
function reveal() {
  if (mode.type === 'idle') return;
  const f = field.getBoundingClientRect(), s = scroller.getBoundingClientRect();
  // In an item taller than the screen, leave the view on the cursor unless it is at the end.
  if (f.height > s.height && field.selectionEnd < field.value.length) return;
  if (f.bottom > s.bottom) scroller.scrollTop += f.bottom - s.bottom + 8;
  else if (f.top < s.top) scroller.scrollTop -= s.top - f.top;
}

function fitKeyboard() {
  const keyboard = app.clientHeight - visualViewport.height;
  scroller.style.bottom = keyboard > 100 ? keyboard + 8 + 'px' : '';
  window.scrollTo(0, 0);
  reveal();
}

let glow;
field.addEventListener('input', () => {
  border.classList.add('active');
  clearTimeout(glow);
  glow = setTimeout(() => border.classList.remove('active'), 600);
  // An edit is saved as it is typed; an emptied item is only removed once you leave it.
  if (mode.type === 'edit' && clean(field.value)) commit();
  sizeField();
  reveal();
});

field.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.isComposing) return;
  e.preventDefault();
  if (!commit()) return;
  if (mode.type === 'edit') return field.blur();
  render();
  reveal();
});

field.addEventListener('blur', () => {
  if (!unlocked || mode.type === 'idle') return;
  if (!commit()) return;
  mode = { type: 'idle' };
  field.value = '';
  render();
});

// Stops a tap elsewhere from closing the keyboard before the tap is handled.
for (const node of [notes, $('top')]) {
  node.addEventListener('mousedown', e => { if (e.target !== field) e.preventDefault(); });
}

notes.addEventListener('click', e => {
  if (e.target === field || Date.now() - swipedAt < 350) return;
  const row = e.target.closest('[data-item]'), tail = e.target.closest('[data-list]');
  if (row) {
    const item = find(row.dataset.item);
    write({ type: 'edit', item: item.id }, item.text);
  } else if (tail) {
    write({ type: 'add', list: tail.dataset.list, created: Number(tail.dataset.created) });
  } else {
    field.blur(); // blank space only puts the keyboard away
  }
});
$('top').addEventListener('click', () => { if (view === 'note') newList(); });

/* ---------- note and history ---------- */

function show(next) {
  view = next;
  const note = view === 'note';
  notes.hidden = !note;
  history_.hidden = note;
  $('top').hidden = !note;
  $('open-history').hidden = !note;
  $('close-history').hidden = note;
  scroller.scrollTop = 0;
  render();
}
$('open-history').addEventListener('click', () => {
  if (!commit()) return;
  mode = { type: 'idle' };
  field.value = '';
  field.blur();
  show('history');
});
$('close-history').addEventListener('click', () => show('note'));

/* ---------- Face ID ---------- */

const random = n => crypto.getRandomValues(new Uint8Array(n));
const toText = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const toBytes = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));

let asking = false, failures = 0;

async function createPasskey() {
  const cred = await navigator.credentials.create({ publicKey: {
    challenge: random(32),
    rp: { name: 'Notes V1' },
    user: { id: random(16), name: 'braindump-v1', displayName: 'braindump-v1' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' },
    timeout: 60000,
  } });
  localStorage.setItem(PASSKEY, toText(cred.rawId));
}

async function checkPasskey(id) {
  const result = await navigator.credentials.get({ publicKey: {
    challenge: random(32),
    allowCredentials: [{ type: 'public-key', id: toBytes(id), transports: ['internal'] }],
    userVerification: 'required',
    timeout: 60000,
  } });
  if (!(new Uint8Array(result.response.authenticatorData)[32] & 4)) throw new Error('not verified');
}

async function unlock(tapped) {
  if (unlocked || asking) return;
  const id = localStorage.getItem(PASSKEY);
  if (!id && !tapped) { message.textContent = 'Tap to set up Face ID'; return; }
  asking = true;
  try {
    // A passkey that was removed from the phone can never succeed, so after
    // three failed tries a tap makes a new one (which also needs Face ID).
    if (!id || (tapped && failures >= 3)) { failures = 0; await createPasskey(); }
    else await checkPasskey(id);
    open();
  } catch (e) {
    failures++;
    message.textContent = localStorage.getItem(PASSKEY) ? 'Tap to unlock' : 'Tap to set up Face ID';
  } finally {
    asking = false;
  }
}

function open() {
  try {
    db = load();
  } catch (e) {
    message.textContent = 'Your notes could not be read. Nothing has been changed.';
    return;
  }
  unlocked = true;
  lock.hidden = true;
  message.textContent = '';
  show('note');
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
}

// Leaving the app saves what was typed and removes the notes from the screen.
function close() {
  if (unlocked) {
    commit();
    unlocked = false;
    mode = { type: 'idle' };
    field.value = '';
    field.blur();
    db = null;
    for (const node of [...notes.childNodes]) if (node !== field) node.remove();
    history_.replaceChildren();
    lock.hidden = false;
  }
}

lock.addEventListener('click', () => unlock(true));

let left = false;
document.addEventListener('visibilitychange', () => {
  if (asking) return;
  if (document.visibilityState === 'hidden') { left = true; close(); }
  // A fresh load is what lets Face ID come up again without a tap.
  else if (left) location.reload();
});
window.addEventListener('pagehide', () => { if (!asking) close(); });
window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });

visualViewport.addEventListener('resize', fitKeyboard);
visualViewport.addEventListener('scroll', fitKeyboard);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

unlock(false);
