// Pantalla completa "Organizar carpetas": juntar (arrastrando, marcando o con sugerencias),
// renombrar y deshacer. No toca ningún archivo: solo cambia la carpeta propuesta.
import {
  listFolders, suggestMerges, mergeFolders, renameFolder, isMergeableType, snapshotFolders, restoreFolders,
} from './folders.js';

const $ = (id) => document.getElementById(id);
export const ICON = { keydate: '🎂', trip: '📍', home: '🏠', noplace: '❓', delete: '🗑️', dup: '♊' };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function dateRange(a, b) {
  const f = (d, o) => d.toLocaleDateString('es-ES', o);
  const full = { day: 'numeric', month: 'short', year: 'numeric' };
  return a.toDateString() === b.toDateString() ? f(a, full) : `${f(a, { day: 'numeric', month: 'short' })} – ${f(b, full)}`;
}

/** Miniatura recortada para llenar un recuadro. */
export function thumbCanvas(thumb, w, h) {
  const c = document.createElement('canvas');
  c.width = w * 2; c.height = h * 2;
  if (thumb) {
    const s = Math.max(c.width / thumb.width, c.height / thumb.height);
    const dw = thumb.width * s, dh = thumb.height * s;
    c.getContext('2d').drawImage(thumb, (c.width - dw) / 2, (c.height - dh) / 2, dw, dh);
  }
  return c;
}

/** opts: { getItems, onChange, onView(folder), onNext, notify(msg) } (notify('') oculta el aviso) */
export function createOrganizer(opts) {
  const root = $('organizer');
  let folders = [];
  let history = [];
  let selected = new Set();
  let dragKeys = null;

  const byKey = (key) => folders.find((f) => f.key === key);
  const tileOf = (key) => [...root.querySelectorAll('.tile')].find((t) => t.dataset.key === key);

  /** Ejecuta un cambio guardando antes el estado para «Deshacer». */
  function commit(snap) {
    history.push(snap);
    opts.onChange();
  }

  function merge(sources, target) {
    const srcs = sources.filter((f) => f && f.key !== target.key && isMergeableType(f.type));
    if (!srcs.length || !isMergeableType(target.type)) return;
    const snap = snapshotFolders(opts.getItems());
    mergeFolders(srcs, target);
    selected.clear();
    commit(snap);
    render();
    opts.notify(`${srcs.map((s) => `«${s.group}»`).join(', ')} → «${target.group}». Puedes cambiarle el nombre o deshacer.`);
    const tile = tileOf(target.key);
    tile?.scrollIntoView({ block: 'nearest' });
    tile?.classList.add('flash');
  }

  function rename(tile, input) {
    const folder = byKey(tile.dataset.key);
    const snap = snapshotFolders(opts.getItems());
    const r = renameFolder(folders, folder, input.value);
    if (r.status === 'renamed') {
      // Se actualiza la tarjeta sin redibujar todo, para no perder el siguiente clic
      const oldKey = folder.key;
      const newKey = `${folder.yearDir}/${r.name}`;
      commit(snap);
      folders = listFolders(opts.getItems());
      if (selected.delete(oldKey)) selected.add(newKey);
      tile.dataset.key = newKey;
      tile.dataset.name = r.name;
      input.value = r.name;
      renderBar();
      return;
    }
    input.value = folder.group;
    if (r.status === 'empty') opts.notify('El nombre no puede estar vacío.');
    if (r.status === 'conflict') {
      if (!isMergeableType(folder.type) || !isMergeableType(r.existing.type)) {
        opts.notify(`Ya hay una carpeta «${r.existing.group}» en ${folder.yearDir}. Elige otro nombre.`);
      } else if (confirm(`Ya existe «${r.existing.group}» en ${folder.yearDir}. ¿Quieres juntar las dos carpetas?`)) {
        merge([folder], r.existing);
      }
    }
  }

  function makeTile(f) {
    const tile = document.createElement('article');
    const mergeable = isMergeableType(f.type);
    tile.className = `tile ${f.type}`;
    tile.dataset.key = f.key;
    tile.dataset.name = f.group;

    const thumbs = document.createElement('button');
    thumbs.className = 'thumbs';
    thumbs.title = 'Ver los archivos de esta carpeta';
    thumbs.setAttribute('aria-label', `Ver los archivos de ${f.group}`);
    const withThumb = f.items.filter((i) => i.thumb);
    const step = Math.max(1, withThumb.length / 4);
    for (let i = 0; i < 4; i++) thumbs.append(thumbCanvas(withThumb[Math.floor(i * step)]?.thumb, 120, 90));
    thumbs.onclick = () => opts.onView(byKey(tile.dataset.key));

    const row = document.createElement('div');
    row.className = 'tile-name';
    const icon = document.createElement('span');
    icon.textContent = ICON[f.type];
    const input = document.createElement('input');
    input.value = f.group;
    input.maxLength = 60;
    input.title = 'Pulsa para cambiar el nombre';
    input.setAttribute('aria-label', 'Nombre de la carpeta');
    input.onkeydown = (e) => {
      if (e.key === 'Enter') input.blur();
      if (e.key === 'Escape') { input.value = byKey(tile.dataset.key).group; input.blur(); }
    };
    input.onchange = () => rename(tile, input);
    row.append(icon, input);

    const meta = document.createElement('p');
    meta.className = 'tile-meta';
    meta.textContent = `${plural(f.photos, 'foto', 'fotos')} · ${plural(f.videos, 'vídeo', 'vídeos')}`;
    const dates = document.createElement('p');
    dates.className = 'tile-meta';
    dates.textContent = dateRange(f.start, f.end);
    tile.append(thumbs, row, meta, dates);

    if (mergeable) {
      const label = document.createElement('label');
      label.className = 'tile-check';
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = selected.has(f.key);
      check.setAttribute('aria-label', `Marcar ${f.group}`);
      check.onchange = () => {
        if (check.checked) selected.add(tile.dataset.key); else selected.delete(tile.dataset.key);
        tile.classList.toggle('selected', check.checked);
        renderBar();
      };
      label.append(check);
      tile.append(label);
      tile.classList.toggle('selected', check.checked);
      setupDrag(tile, input);
    }
    return tile;
  }

  function setupDrag(tile, input) {
    tile.draggable = true;
    // Mientras se escribe el nombre no se arrastra: así se puede seleccionar el texto
    input.onpointerdown = () => { tile.draggable = false; };
    input.onblur = () => { tile.draggable = true; };
    input.onpointerup = () => { if (document.activeElement !== input) tile.draggable = true; };

    tile.ondragstart = (e) => {
      const key = tile.dataset.key;
      dragKeys = selected.has(key) ? [...selected] : [key];
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', key);
      requestAnimationFrame(() => {
        root.classList.add('is-dragging');
        dragKeys?.forEach((k) => tileOf(k)?.classList.add('dragging'));
      });
    };
    tile.ondragend = () => {
      dragKeys = null;
      root.classList.remove('is-dragging');
      root.querySelectorAll('.dragging, .drop').forEach((t) => t.classList.remove('dragging', 'drop'));
    };
    tile.ondragover = (e) => {
      if (!dragKeys || dragKeys.includes(tile.dataset.key)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      tile.classList.add('drop');
    };
    tile.ondragleave = (e) => { if (!tile.contains(e.relatedTarget)) tile.classList.remove('drop'); };
    tile.ondrop = (e) => {
      e.preventDefault();
      const keys = dragKeys;
      tile.ondragend();
      if (keys && !keys.includes(tile.dataset.key)) merge(keys.map(byKey), byKey(tile.dataset.key));
    };
  }

  /** Barra superior y sugerencias (sin redibujar las carpetas). */
  function renderBar() {
    $('orgCount').textContent = plural(folders.length, 'carpeta', 'carpetas');
    $('orgUndo').disabled = !history.length;
    $('orgMerge').disabled = selected.size < 2;
    $('orgMerge').textContent = selected.size > 1 ? `Juntar ${selected.size} marcadas` : 'Juntar marcadas';
    const box = $('orgSuggest');
    box.innerHTML = '';
    for (const s of suggestMerges(folders)) {
      const row = document.createElement('div');
      row.className = 'suggest';
      const text = document.createElement('span');
      text.textContent = `💡 ${s.place} está en ${s.folders.length} carpetas de ${s.yearDir}: ${s.folders.map((f) => f.group).join(', ')}`;
      const btn = document.createElement('button');
      btn.className = 'btn small';
      btn.textContent = 'Juntar';
      btn.onclick = () => merge(s.folders.slice(1), s.folders[0]);
      row.append(text, btn);
      box.append(row);
    }
  }

  function render() {
    folders = listFolders(opts.getItems());
    selected = new Set([...selected].filter(byKey));
    const box = $('orgFolders');
    const scroll = $('orgBody').scrollTop;
    box.innerHTML = '';
    for (const year of new Set(folders.map((f) => f.yearDir))) {
      const list = folders.filter((f) => f.yearDir === year);
      const h = document.createElement('h3');
      h.textContent = `📁 ${year}`;
      const n = document.createElement('span');
      n.textContent = plural(list.length, 'carpeta', 'carpetas');
      h.append(n);
      const grid = document.createElement('div');
      grid.className = 'tiles';
      grid.append(...list.map(makeTile));
      box.append(h, grid);
    }
    renderBar();
    $('orgBody').scrollTop = scroll;
  }

  $('orgUndo').onclick = () => {
    const snap = history.pop();
    if (!snap) return;
    restoreFolders(snap);
    opts.notify('');
    opts.onChange();
    render();
  };
  $('orgMerge').onclick = () => {
    const list = folders.filter((f) => selected.has(f.key));
    if (list.length > 1) merge(list.slice(1), list[0]); // conserva la más antigua
  };
  const close = () => { root.hidden = true; };
  $('orgClose').onclick = close;
  $('orgNext').onclick = () => { close(); opts.onNext(); };

  return {
    open() { selected.clear(); root.hidden = false; $('orgBody').scrollTop = 0; render(); },
    close,
    /** Olvida el historial: se llama con cada análisis nuevo. */
    reset() { history = []; selected.clear(); close(); },
    get isOpen() { return !root.hidden; },
  };
}
