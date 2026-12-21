// FotoRDENA — orquestación de la interfaz.
import { loadSettings, saveSettings, DEFAULT_SETTINGS, FOLDERS } from './config.js';
import { readMeta } from './metadata.js';
import { analyzePhoto } from './quality.js';
import { supportsFolders, pickFolder, scanFolder, fingerprint, copyFile } from './files.js';
import { groupItems, buildPaths, chooseTripName, safeFolderName } from './grouping.js';
import { placesForTrip, searchPlace } from './geocode.js';
import { PileAnimation, videoThumb } from './animation.js';
import { makeDemoItems, demoPlaceFor, DEMO_HOME_ZONES, DEMO_KEY_DATES } from './demo.js';

const $ = (id) => document.getElementById(id);
const state = {
  settings: loadSettings(),
  origin: null,
  dest: null,
  items: [],
  cards: new Map(),
  demo: false,
  phase: 'idle', // idle | analyzing | ready | sorting | sorted | copying
};

const anim = new PileAnimation($('fx'), () => $('center').getBoundingClientRect());

// ---------------- utilidades de interfaz ----------------
function toast(msg, ms = 4000) {
  const t = $('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.hidden = true; }, ms);
}

function setProgress(el, bar, text, done, total, label) {
  el.hidden = false;
  bar.style.width = total ? `${Math.round((done / total) * 100)}%` : '0%';
  text.textContent = label;
}

const counters = { total: 0, photos: 0, videos: 0, del: 0, dups: 0 };
function renderCounters() {
  $('cTotal').textContent = counters.total;
  $('cPhotos').textContent = counters.photos;
  $('cVideos').textContent = counters.videos;
  $('cDelete').textContent = counters.del;
  $('cDups').textContent = counters.dups;
}
function resetCounters() { Object.assign(counters, { total: state.items.length, photos: 0, videos: 0, del: 0, dups: 0 }); renderCounters(); }

function updateButtons() {
  const busy = state.phase === 'analyzing' || state.phase === 'sorting' || state.phase === 'copying';
  $('btnOrigin').disabled = busy;
  $('btnDest').disabled = busy;
  $('btnDemo').disabled = busy;
  $('btnAnalyze').disabled = busy || !state.origin || !state.dest;
  $('btnOrigin').classList.toggle('set', !!state.origin);
  $('btnDest').classList.toggle('set', !!state.dest);
  $('btnSort').hidden = state.phase !== 'ready';
  $('btnReplay').hidden = state.phase !== 'sorted';
  $('btnPreview').hidden = state.phase !== 'sorted';
  $('pileHint').hidden = state.phase !== 'idle';
}

function setTitle(folderName) {
  if (folderName) {
    $('title').innerHTML = `Ordenando la carpeta <em></em>`;
    $('title').querySelector('em').textContent = folderName;
  } else {
    $('title').textContent = 'FotoRDENA';
  }
}

// ---------------- tarjetas ----------------
function cardKeyOf(item) {
  if (item.dupOf) return 'dups';
  return item.segments.slice(0, 2).join('/');
}

const canEdit = () => state.phase === 'ready' || state.phase === 'sorted';
const isGroup = (c) => c.type !== 'dup';                       // se puede renombrar
const isMergeable = (c) => ['trip', 'keydate', 'home', 'noplace'].includes(c.type); // se puede juntar

/** (Re)crea las tarjetas a partir de la carpeta de cada archivo. */
function buildCards() {
  state.cards.clear();
  $('tripCards').innerHTML = '';
  $('otherCards').innerHTML = '';
  const sorted = state.phase === 'sorted';
  for (const it of state.items) {
    const key = cardKeyOf(it);
    if (!state.cards.has(key)) {
      const isDup = key === 'dups';
      const [yearDir, group] = isDup ? ['', 'Duplicados'] : it.segments;
      const type = isDup ? 'dup' : it.type;
      state.cards.set(key, { key, type, yearDir, group, items: [], shown: 0, photos: 0, videos: 0, el: null, firstDate: it.date });
    }
    const c = state.cards.get(key);
    c.items.push(it);
    if (it.date < c.firstDate) c.firstDate = it.date;
    if (sorted) {
      c.shown++;
      if (!it.dupOf && it.type !== 'delete') { if (it.kind === 'video') c.videos++; else c.photos++; }
    }
  }
  const rank = { home: 1, noplace: 2, delete: 3, dup: 4 };
  const cards = [...state.cards.values()];
  const left = (c) => c.type === 'trip' || c.type === 'keydate';
  const trips = cards.filter(left).sort((a, b) => a.firstDate - b.firstDate);
  const others = cards.filter((c) => !left(c)).sort((a, b) => (a.yearDir.localeCompare(b.yearDir)) || rank[a.type] - rank[b.type] || a.firstDate - b.firstDate);
  for (const c of trips) $('tripCards').append(makeCardEl(c));
  for (const c of others) $('otherCards').append(makeCardEl(c));
  if (!trips.length) $('tripCards').innerHTML = '<p class="empty">No se han encontrado viajes ni fechas clave</p>';
  if (!others.length) $('otherCards').innerHTML = '<p class="empty">Nada por aquí</p>';
}

const ICON = { keydate: '🎂', trip: '📍', home: '🏠', noplace: '❓', delete: '🗑️', dup: '♊' };
let dragging = null;

function makeCardEl(c) {
  const el = document.createElement('div');
  el.className = `card ${c.type}`;
  el.tabIndex = 0;
  el.setAttribute('role', 'button');
  el.innerHTML = '<span class="name"></span><span class="count">0</span><span class="year"></span><span class="split"></span>';
  el.querySelector('.name').textContent = `${ICON[c.type]} ${c.group}`;
  el.querySelector('.year').textContent = c.type === 'dup' ? 'No se copian' : c.yearDir;
  if (isGroup(c)) {
    const edit = document.createElement('button');
    edit.className = 'edit';
    edit.title = 'Cambiar el nombre de la carpeta';
    edit.setAttribute('aria-label', `Cambiar el nombre de ${c.group}`);
    edit.textContent = '✏️';
    edit.addEventListener('click', (e) => { e.stopPropagation(); openRename(c); });
    el.querySelector('.name').after(edit);
  }
  el.addEventListener('click', () => openCard(c));
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter') openCard(c); });

  // Arrastrar una tarjeta sobre otra para juntar las carpetas
  if (isMergeable(c)) {
    el.draggable = true;
    el.title = 'Arrastra esta tarjeta sobre otra para juntar las dos carpetas';
    el.addEventListener('dragstart', (e) => {
      if (!canEdit()) { e.preventDefault(); return; }
      dragging = c;
      el.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', c.key);
    });
    el.addEventListener('dragend', () => {
      dragging = null;
      el.classList.remove('dragging');
      document.querySelectorAll('.card.drop').forEach((x) => x.classList.remove('drop'));
    });
    el.addEventListener('dragover', (e) => {
      if (!dragging || dragging === c) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      el.classList.add('drop');
    });
    el.addEventListener('dragleave', () => el.classList.remove('drop'));
    el.addEventListener('drop', (e) => {
      e.preventDefault();
      el.classList.remove('drop');
      if (dragging && dragging !== c) mergeCards(dragging, c);
    });
  }
  c.el = el;
  renderCard(c);
  return el;
}

function renderCard(c) {
  if (!c.el) return;
  c.el.querySelector('.count').textContent = c.shown;
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  const split = c.type === 'delete' || c.type === 'dup' ? '' : `${n(c.photos, 'foto', 'fotos')} · ${n(c.videos, 'vídeo', 'vídeos')}`;
  c.el.querySelector('.split').textContent = split;
}

// ---------------- juntar y renombrar carpetas ----------------
let undoStack = null;

function snapshot() {
  return state.items.map((it) => [it, it.segments, it.type]);
}

function restore(snap) {
  for (const [it, segments, type] of snap) { it.segments = segments; it.type = type; }
  buildCards();
  if (state.phase === 'sorted') syncCounters();
}

/** Cambia la carpeta (año + grupo) de todos los archivos de una tarjeta. */
function moveCardItems(c, yearDir, group, type) {
  for (const it of c.items) {
    it.segments = [yearDir, group, ...it.segments.slice(2)];
    it.type = type;
  }
}

function mergeCards(src, target) {
  const snap = snapshot();
  const n = src.items.length;
  moveCardItems(src, target.yearDir, target.group, target.type);
  buildCards();
  undoStack = snap;
  toastUndo(`«${src.group}» se ha juntado con «${target.group}» (${n} archivos).`);
  const t = [...state.cards.values()].find((x) => x.yearDir === target.yearDir && x.group === target.group);
  if (t?.el) { bump(t); t.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
}

let renaming = null;
function openRename(c) {
  if (!canEdit()) return toast('Espera a que termine el análisis para cambiar nombres.');
  renaming = c;
  $('renameYear').textContent = `${c.yearDir} /`;
  $('renameInput').value = c.group;
  $('renameError').textContent = '';
  $('dlgRename').showModal();
  $('renameInput').select();
}

function applyRename() {
  const c = renaming;
  const name = safeFolderName($('renameInput').value);
  if (!$('renameInput').value.trim()) { $('renameError').textContent = 'El nombre no puede estar vacío.'; return; }
  if (name === c.group) { $('dlgRename').close(); return; }
  const existing = [...state.cards.values()].find((x) => x !== c && x.type !== 'dup' && x.yearDir === c.yearDir && x.group.toLowerCase() === name.toLowerCase());
  if (existing) {
    if (!isMergeable(c) || !isMergeable(existing)) {
      $('renameError').textContent = `Ya hay una carpeta «${existing.group}» en ${c.yearDir}. Elige otro nombre.`;
      return;
    }
    if (!confirm(`Ya existe «${existing.group}» en ${c.yearDir}. ¿Quieres juntar las dos carpetas?`)) return;
    $('dlgRename').close();
    mergeCards(c, existing);
    return;
  }
  const snap = snapshot();
  const old = c.group;
  moveCardItems(c, c.yearDir, name, c.type);
  $('dlgRename').close();
  buildCards();
  undoStack = snap;
  toastUndo(`«${old}» ahora se llama «${name}».`);
}

function toastUndo(msg) {
  const t = $('toast');
  t.innerHTML = '';
  const span = document.createElement('span'); span.textContent = msg;
  const btn = document.createElement('button');
  btn.className = 'btn small'; btn.textContent = 'Deshacer';
  btn.onclick = () => { if (undoStack) { restore(undoStack); undoStack = null; } t.hidden = true; };
  t.append(span, btn);
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.hidden = true; }, 8000);
}

/** Recalcula los contadores generales a partir de las tarjetas (tras juntar o deshacer). */
function syncCounters() {
  counters.photos = 0; counters.videos = 0; counters.del = 0; counters.dups = 0;
  for (const it of state.items) {
    if (it.dupOf) counters.dups++;
    else if (it.type === 'delete') counters.del++;
    else if (it.kind === 'video') counters.videos++;
    else counters.photos++;
  }
  renderCounters();
}

function bump(c) {
  c.el.classList.add('bump');
  clearTimeout(c._bump);
  c._bump = setTimeout(() => c.el.classList.remove('bump'), 180);
}

function arrive(item) {
  const c = state.cards.get(cardKeyOf(item));
  c.shown++;
  if (item.dupOf) counters.dups++;
  else if (item.type === 'delete') counters.del++;
  else if (item.kind === 'video') { counters.videos++; c.videos++; }
  else { counters.photos++; c.photos++; }
  renderCard(c);
  renderCounters();
}

function openCard(c) {
  $('cardTitle').textContent = `${ICON[c.type]} ${c.group}`;
  $('cardPath').textContent = c.type === 'dup'
    ? 'Estos archivos son copias exactas de otros: no se vuelven a copiar.'
    : `Destino: ${c.yearDir}/${c.group}`;
  const list = $('cardList');
  list.innerHTML = '';
  for (const it of [...c.items].sort((a, b) => a.date - b.date)) {
    const row = document.createElement('div');
    row.className = 'file-row';
    const p = document.createElement('span'); p.className = 'p';
    p.textContent = it.path;
    p.title = `${it.path}\n${it.date.toLocaleString('es-ES')} (fecha según ${it.dateSource || 'metadatos'})`;
    const r = document.createElement('span'); r.className = 'r';
    r.textContent = it.dupOf ? `= ${it.dupOf}` : (it.reasons?.length ? it.reasons.join(', ') : it.date.toLocaleDateString('es-ES'));
    if (!it.dupOf && !it.reasons?.length) r.style.color = 'var(--muted)';
    row.append(p, r);
    list.append(row);
  }
  $('dlgCard').showModal();
}

// ---------------- elegir carpetas ----------------
async function chooseOrigin() {
  if (!supportsFolders()) return toast('Tu navegador no permite elegir carpetas. Usa Google Chrome o Microsoft Edge en el ordenador.', 7000);
  try {
    state.origin = await pickFolder('read', 'fotordena-origen');
    $('originName').textContent = state.origin.name;
    state.demo = false;
    setTitle(state.origin.name);
    $('subtitle').textContent = 'Ahora elige la carpeta de destino';
    await checkFolders();
  } catch (e) { if (e.name !== 'AbortError') toast(`No se pudo abrir la carpeta: ${e.message}`); }
  updateButtons();
}

async function chooseDest() {
  if (!supportsFolders()) return toast('Tu navegador no permite elegir carpetas. Usa Google Chrome o Microsoft Edge en el ordenador.', 7000);
  try {
    state.dest = await pickFolder('readwrite', 'fotordena-destino');
    $('destName').textContent = state.dest.name;
    $('subtitle').textContent = 'Pulsa «Analizar» para revisar tus fotos';
    await checkFolders();
  } catch (e) { if (e.name !== 'AbortError') toast(`No se pudo abrir la carpeta: ${e.message}`); }
  updateButtons();
}

/** El destino no puede ser el origen ni estar dentro de él (el origen no se toca). */
async function checkFolders() {
  if (!state.origin || !state.dest) return;
  const same = await state.origin.isSameEntry(state.dest);
  const inside = !same && (await state.origin.resolve(state.dest)) !== null;
  if (same || inside) {
    toast('El destino no puede ser la carpeta de origen ni estar dentro de ella: las fotos en bruto no se tocan. Elige otra carpeta de destino.', 8000);
    state.dest = null;
    $('destName').textContent = 'sin elegir';
  }
}

// ---------------- análisis ----------------
async function analyze() {
  state.phase = 'analyzing'; state.demo = false;
  updateButtons();
  if (!state.settings.homeZones.length) {
    toast('Aún no has añadido tu zona de casa en Ajustes ⚙️: las fotos de casa saldrán como un viaje más.', 7000);
  }
  anim.clear();
  state.items = [];
  $('tripCards').innerHTML = '<p class="empty">Analizando…</p>';
  $('otherCards').innerHTML = '<p class="empty">Analizando…</p>';
  const P = [$('progress'), $('progressBar'), $('progressText')];
  try {
    setProgress(...P, 0, 0, 'Buscando fotos y vídeos en las carpetas…');
    const entries = await scanFolder(state.origin, {
      onProgress: (n) => setProgress(...P, 0, 0, `Buscando fotos y vídeos… ${n} encontrados`),
    });
    if (!entries.length) {
      toast('No se han encontrado fotos ni vídeos en esa carpeta.');
      state.phase = 'idle';
      $('progress').hidden = true;
      return;
    }
    counters.total = entries.length; renderCounters();

    let done = 0;
    const items = new Array(entries.length);
    let next = 0;
    async function worker() {
      while (next < entries.length) {
        const i = next++;
        const { handle, path } = entries[i];
        const item = { id: `f${i}`, path, handle, reasons: [] };
        try {
          const file = await handle.getFile();
          item.name = file.name;
          item.size = file.size;
          item.kind = /\.(mp4|mov|m4v|3gp|avi|mkv|mts|m2ts|wmv|webm)$/i.test(file.name) ? 'video' : 'photo';
          const meta = await readMeta(file, item.kind);
          Object.assign(item, { date: meta.date, dateSource: meta.dateSource, lat: meta.lat, lon: meta.lon });
          if (item.kind === 'photo') {
            const q = await analyzePhoto(file, meta);
            item.thumb = q.thumb; item.toDelete = q.toDelete; item.reasons = q.reasons;
          } else {
            const v = await videoThumb(file);
            item.thumb = v.thumb;
          }
          item.hash = await fingerprint(file);
        } catch (e) {
          item.error = e.message;
          item.date = item.date || new Date();
        }
        items[i] = item;
        anim.add(item, item.thumb);
        done++;
        setProgress(...P, done, entries.length, `Analizando ${done} de ${entries.length}…`);
      }
    }
    await Promise.all([worker(), worker(), worker(), worker()]);

    // Regla 9: duplicados (mismo contenido) -> solo se copia el primero
    const seen = new Map();
    for (const it of [...items].sort((a, b) => a.path.localeCompare(b.path))) {
      if (!it.hash) continue;
      if (seen.has(it.hash)) it.dupOf = seen.get(it.hash).path;
      else seen.set(it.hash, it);
    }
    state.items = items;
    await planFolders(P, async (trip) => placesForTrip(trip.items, 12, () => {}));
    finishAnalysis();
  } catch (e) {
    toast(`Error al analizar: ${e.message}`, 8000);
    state.phase = 'idle';
    $('progress').hidden = true;
    updateButtons();
  }
}

/** Agrupa, pone nombre a los viajes y calcula la carpeta de cada archivo. */
async function planFolders(P, getPlaces, settings = state.settings) {
  const unique = state.items.filter((i) => !i.dupOf);
  const grouping = groupItems(unique, settings);
  const names = new Map();
  let k = 0;
  for (const trip of grouping.trips) {
    k++;
    if (P) setProgress(...P, k, grouping.trips.length, `Buscando el nombre de los lugares (${k} de ${grouping.trips.length})…`);
    const places = await getPlaces(trip);
    names.set(trip.key, chooseTripName(places));
  }
  const paths = buildPaths(unique, grouping, names);
  for (const it of unique) {
    it.type = grouping.assignments.get(it.id).type;
    it.segments = paths.get(it.id);
  }
  // Los duplicados se muestran pero no se copian
  for (const it of state.items) if (it.dupOf) { it.type = 'dup'; it.segments = ['', 'Duplicados']; }
}

function finishAnalysis() {
  $('progress').hidden = true;
  buildCards();
  resetCounters();
  state.phase = 'ready';
  $('subtitle').textContent = `${state.items.length} archivos analizados. Pulsa la barra espaciadora para ordenarlos.`;
  updateButtons();
}

// ---------------- animación de ordenar ----------------
async function sort() {
  if (state.phase !== 'ready') return;
  state.phase = 'sorting';
  $('subtitle').textContent = 'Ordenando…';
  updateButtons();
  const inPile = new Set();
  // La pila tiene como mucho 300 fotos; el resto se cuenta sin animación
  const pileItems = anim.pile.map((p) => p.item);
  pileItems.forEach((i) => inPile.add(i));
  const rest = state.items.filter((i) => !inPile.has(i));

  let interval = 420;
  let pending = pileItems.length;
  await new Promise((resolve) => {
    if (!pending) return resolve();
    const step = () => {
      const top = anim.pile[anim.pile.length - 1];
      if (!top) return;
      const card = state.cards.get(cardKeyOf(top.item));
      anim.launch(card.el, () => {
        arrive(top.item); bump(card);
        if (--pending === 0) resolve();
      });
      interval = Math.max(28, interval * 0.9);
      if (anim.pile.length) setTimeout(step, interval);
    };
    step();
  });
  // Resto sin animación, en tandas, para que los contadores suban
  for (let i = 0; i < rest.length; i++) {
    arrive(rest[i]);
    if (i % 25 === 0) await new Promise((r) => requestAnimationFrame(r));
  }
  state.phase = 'sorted';
  $('subtitle').textContent = 'Listo. Arrastra una tarjeta sobre otra para juntar lugares, o pulsa ✏️ para cambiar un nombre. Después, «Ver carpetas».';
  updateButtons();
  openPreview();
}

function replay() {
  if (state.phase !== 'sorted') return;
  anim.clear();
  for (const c of state.cards.values()) { c.shown = 0; c.photos = 0; c.videos = 0; renderCard(c); }
  const withThumbs = state.items.slice(0, 300);
  withThumbs.forEach((it) => anim.add(it, it.thumb));
  resetCounters();
  state.phase = 'ready';
  updateButtons();
  setTimeout(sort, 600);
}

// ---------------- vista previa y copia ----------------
function treeText() {
  const tree = new Map();
  for (const it of state.items) {
    if (it.dupOf) continue;
    const key = it.segments.join('/');
    tree.set(key, (tree.get(key) || 0) + 1);
  }
  const lines = [];
  const seen = new Set();
  for (const key of [...tree.keys()].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }))) {
    const segs = key.split('/');
    for (let d = 0; d < segs.length; d++) {
      const pre = segs.slice(0, d + 1).join('/');
      if (seen.has(pre)) continue;
      seen.add(pre);
      const leaf = d === segs.length - 1;
      lines.push(`${'   '.repeat(d)}📁 ${segs[d]}${leaf ? `  (${tree.get(key)})` : ''}`);
    }
  }
  const dups = state.items.filter((i) => i.dupOf).length;
  if (dups) lines.push('', `♊ ${dups} duplicados que no se copian`);
  return lines.join('\n');
}

function openPreview() {
  const n = state.items.filter((i) => !i.dupOf).length;
  $('previewDest').textContent = state.demo
    ? 'Modo demo: así quedarían tus carpetas. En la demo no se copia nada.'
    : `Dentro de «${state.dest.name}». Los originales de «${state.origin.name}» no se tocan.`;
  $('previewTree').textContent = treeText();
  $('copyProgress').hidden = true;
  $('btnCopy').textContent = state.demo ? 'Copiar (no disponible en demo)' : `¿Copiar ${n} archivos?`;
  $('btnCopy').disabled = state.demo;
  $('dlgPreview').showModal();
}

async function copyAll() {
  if (state.demo || state.phase !== 'sorted') return;
  try {
    const perm = await state.dest.requestPermission({ mode: 'readwrite' });
    if (perm !== 'granted') return toast('Sin permiso para escribir en la carpeta de destino.');
  } catch { /* algunos navegadores ya lo tienen concedido */ }
  state.phase = 'copying';
  updateButtons();
  $('btnCopy').disabled = true;
  $('btnClosePreview').disabled = true;
  const todo = state.items.filter((i) => !i.dupOf && !i.error);
  const res = { copied: 0, skipped: 0, failed: [] };
  const cache = new Map();
  const P = [$('copyProgress'), $('copyBar'), $('copyText')];
  for (let i = 0; i < todo.length; i++) {
    const it = todo[i];
    setProgress(...P, i, todo.length, `Copiando ${i + 1} de ${todo.length}: ${it.name}`);
    try {
      const file = await it.handle.getFile();
      const r = await copyFile(state.dest, it.segments, file, cache);
      if (r.status === 'copied') res.copied++; else res.skipped++;
    } catch (e) {
      res.failed.push(`${it.path}: ${e.message}`);
    }
  }
  setProgress(...P, todo.length, todo.length,
    `Hecho: ${res.copied} copiados` +
    (res.skipped ? `, ${res.skipped} ya estaban en el destino` : '') +
    (res.failed.length ? `, ${res.failed.length} con error` : '') + '.');
  if (res.failed.length) console.warn('Errores al copiar:', res.failed);
  $('btnClosePreview').disabled = false;
  $('btnCopy').textContent = 'Copiado ✓';
  state.phase = 'sorted';
  $('subtitle').textContent = `Copia terminada en «${state.dest.name}». Revisa «${FOLDERS.toDelete}» y decide qué borrar.`;
  updateButtons();
  $('btnCopy').disabled = true;
}

// ---------------- demo ----------------
async function demo() {
  state.phase = 'analyzing'; state.demo = true;
  updateButtons();
  anim.clear();
  setTitle('Demo');
  const items = makeDemoItems();
  counters.total = items.length; renderCounters();
  const P = [$('progress'), $('progressBar'), $('progressText')];
  for (let i = 0; i < items.length; i++) {
    anim.add(items[i], items[i].thumb);
    setProgress(...P, i + 1, items.length, `Analizando ${i + 1} de ${items.length}…`);
    await new Promise((r) => setTimeout(r, 18));
  }
  state.items = items;
  await planFolders(null, async (trip) => trip.items.filter((i) => Number.isFinite(i.lat)).map((i) => demoPlaceFor(i.lat, i.lon)), { ...state.settings, homeZones: DEMO_HOME_ZONES, keyDates: DEMO_KEY_DATES, keyDateMarginDays: 0 });
  finishAnalysis();
}

// ---------------- ajustes ----------------
function renderZones() {
  const list = $('zoneList');
  list.innerHTML = '';
  state.draftZones.forEach((z, i) => {
    const row = document.createElement('div');
    row.className = 'zone';
    row.innerHTML = `<input placeholder="Nombre" aria-label="Nombre"><input type="number" step="0.0001" aria-label="Latitud" placeholder="Latitud"><input type="number" step="0.0001" aria-label="Longitud" placeholder="Longitud"><input type="number" min="1" aria-label="Radio en km" title="Radio (km)"><span class="zone-btns"><button class="btn ghost small" data-act="find" title="Buscar coordenadas por el nombre" aria-label="Buscar">🔎</button><button class="btn ghost small" data-act="del" aria-label="Quitar">✕</button></span>`;
    const [n, la, lo, ra] = row.querySelectorAll('input');
    n.value = z.name; la.value = z.lat; lo.value = z.lon; ra.value = z.radiusKm;
    n.oninput = () => { z.name = n.value; };
    la.oninput = () => { z.lat = parseFloat(la.value); };
    lo.oninput = () => { z.lon = parseFloat(lo.value); };
    ra.oninput = () => { z.radiusKm = parseFloat(ra.value); };
    row.querySelector('[data-act=del]').onclick = () => { state.draftZones.splice(i, 1); renderZones(); };
    row.querySelector('[data-act=find]').onclick = async () => {
      if (!z.name) return toast('Escribe primero el nombre del lugar, por ejemplo tu ciudad o pueblo.');
      const found = await searchPlace(z.name);
      if (!found) return toast('No he encontrado ese lugar. Prueba con el nombre y la provincia.');
      z.lat = found.lat; z.lon = found.lon;
      la.value = found.lat; lo.value = found.lon;
      toast(`Encontrado: ${found.label}`, 6000);
    };
    list.append(row);
  });
}

const MONTH_NAMES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

function renderKeyDates() {
  const list = $('keyDateList');
  list.innerHTML = '';
  if (!state.draftKeyDates.length) {
    list.innerHTML = '<p class="empty">Aún no hay fechas. Añade, por ejemplo, el cumpleaños de cada persona de la familia.</p>';
  }
  state.draftKeyDates.forEach((k, i) => {
    const row = document.createElement('div');
    row.className = 'keydate';
    row.innerHTML = `<input list="keyDateTypes" aria-label="Tipo" placeholder="Cumple"><input aria-label="Nombre" placeholder="Nombre"><input type="number" min="1" max="31" aria-label="Día" placeholder="Día"><select aria-label="Mes"></select><button class="btn ghost small" aria-label="Quitar">✕</button>`;
    const [ty, nm, dy] = row.querySelectorAll('input');
    const mo = row.querySelector('select');
    MONTH_NAMES.forEach((m, j) => mo.add(new Option(m, j + 1)));
    ty.value = k.type || 'Cumple'; nm.value = k.name || ''; dy.value = k.day || ''; mo.value = k.month || 1;
    ty.oninput = () => { k.type = ty.value; };
    nm.oninput = () => { k.name = nm.value; };
    dy.oninput = () => { k.day = parseInt(dy.value, 10); };
    mo.onchange = () => { k.month = parseInt(mo.value, 10); };
    row.querySelector('button').onclick = () => { state.draftKeyDates.splice(i, 1); renderKeyDates(); };
    list.append(row);
  });
}

function openSettings() {
  state.draftZones = structuredClone(state.settings.homeZones);
  renderZones();
  state.draftKeyDates = structuredClone(state.settings.keyDates || []);
  renderKeyDates();
  $('setKeyMargin').value = state.settings.keyDateMarginDays ?? 0;
  $('setGap').value = state.settings.tripGapHours;
  $('setMaxGap').value = state.settings.tripMaxGapDays;
  $('dlgSettings').showModal();
}

function saveSettingsFromForm() {
  const zones = state.draftZones.filter((z) => z.name && Number.isFinite(z.lat) && Number.isFinite(z.lon) && z.radiusKm > 0);
  const bad = state.draftKeyDates.find((k) => !k.name?.trim() || !(k.day >= 1 && k.day <= 31));
  if (bad) {
    toast('Revisa las fechas clave: cada una necesita un nombre y un día entre 1 y 31.', 6000);
    return;
  }
  const keyDates = state.draftKeyDates.map((k) => ({
    type: (k.type || 'Cumple').trim() || 'Cumple', name: k.name.trim(), day: k.day, month: k.month || 1,
  }));
  state.settings = {
    ...state.settings,
    homeZones: zones,
    keyDates,
    keyDateMarginDays: Math.min(7, Math.max(0, parseInt($('setKeyMargin').value, 10) || 0)),
    tripGapHours: Math.max(1, parseFloat($('setGap').value) || DEFAULT_SETTINGS.tripGapHours),
    tripMaxGapDays: Math.max(1, parseFloat($('setMaxGap').value) || DEFAULT_SETTINGS.tripMaxGapDays),
  };
  saveSettings(state.settings);
  $('dlgSettings').close();
  toast(state.phase === 'idle' ? 'Ajustes guardados.' : 'Ajustes guardados. Vuelve a analizar para aplicarlos.');
}

// ---------------- eventos ----------------
$('btnOrigin').onclick = chooseOrigin;
$('btnDest').onclick = chooseDest;
$('btnAnalyze').onclick = analyze;
$('btnDemo').onclick = demo;
$('btnSort').onclick = sort;
$('btnReplay').onclick = replay;
$('btnPreview').onclick = openPreview;
$('btnCopy').onclick = copyAll;
$('btnClosePreview').onclick = () => $('dlgPreview').close();
$('btnCloseCard').onclick = () => $('dlgCard').close();
$('btnRenameCancel').onclick = () => $('dlgRename').close();
$('formRename').addEventListener('submit', (e) => { e.preventDefault(); applyRename(); });
$('btnSettings').onclick = openSettings;
$('btnSaveSettings').onclick = saveSettingsFromForm;
$('btnAddKeyDate').onclick = () => { state.draftKeyDates.push({ type: 'Cumple', name: '', day: '', month: 1 }); renderKeyDates(); };
// "Valores por defecto" solo restablece los números; no borra tus zonas ni tus fechas clave
$('btnResetSettings').onclick = () => { $('setKeyMargin').value = DEFAULT_SETTINGS.keyDateMarginDays; $('setGap').value = DEFAULT_SETTINGS.tripGapHours; $('setMaxGap').value = DEFAULT_SETTINGS.tripMaxGapDays; };
$('btnAddZone').onclick = () => { state.draftZones.push({ name: '', lat: '', lon: '', radiusKm: 20 }); renderZones(); };

document.addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]') || e.target.matches('input')) return;
  if (e.code === 'Space') { e.preventDefault(); sort(); }
  if (e.key === 'r' || e.key === 'R') replay();
});

if (!supportsFolders()) {
  $('subtitle').textContent = 'Abre FotoRDENA en Google Chrome o Microsoft Edge en el ordenador para ordenar tus carpetas. Mientras, puedes probar la Demo.';
}
updateButtons();
renderCounters();
if (supportsFolders() && !state.settings.homeZones.length) {
  $('subtitle').textContent = 'Primero añade tu zona de casa en Ajustes ⚙️ y después elige la carpeta con tus fotos en bruto.';
}
