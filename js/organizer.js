// Pantalla completa "Organizar carpetas": juntar (arrastrando, marcando o con sugerencias),
// renombrar y deshacer. No toca ningún archivo: solo cambia la carpeta propuesta.
import { isHeic, decodeHeic } from './heic.js';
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

const countText = (f) => `${plural(f.photos, 'foto', 'fotos')} · ${plural(f.videos, 'vídeo', 'vídeos')}`;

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

    tile.tabIndex = 0;
    tile.title = `${f.group}\n${countText(f)}\n${dateRange(f.start, f.end)}\nPulsa para ver algunas fotos`;

    const icon = document.createElement('span');
    icon.className = 'tile-icon';
    icon.textContent = ICON[f.type];
    const input = document.createElement('input');
    input.className = 'tile-name';
    input.value = f.group;
    input.maxLength = 60;
    input.readOnly = true; // se edita con el lápiz; pulsar la carpeta abre la vista previa
    input.tabIndex = -1;
    input.setAttribute('aria-label', 'Nombre de la carpeta');
    input.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') input.blur();
      if (e.key === 'Escape') { input.value = byKey(tile.dataset.key).group; input.blur(); }
    };
    input.onchange = () => rename(tile, input);
    input.onblur = () => { input.readOnly = true; tile.classList.remove('editing'); tile.draggable = mergeable; };

    const count = document.createElement('span');
    count.className = 'tile-count';
    count.textContent = f.items.length;
    const meta = document.createElement('span');
    meta.className = 'tile-meta';
    meta.textContent = dateRange(f.start, f.end);
    const edit = document.createElement('button');
    edit.className = 'tile-edit';
    edit.textContent = '✏️';
    edit.title = 'Cambiar el nombre';
    edit.setAttribute('aria-label', `Cambiar el nombre de ${f.group}`);
    edit.onclick = () => {
      tile.draggable = false; // para poder seleccionar el texto con el ratón
      tile.classList.add('editing');
      input.readOnly = false;
      input.focus();
      input.select();
    };
    tile.append(icon, input, count, meta, edit);
    tile.onclick = (e) => {
      if (e.target.closest('button, label') || tile.classList.contains('editing')) return;
      preview(byKey(tile.dataset.key));
    };
    tile.onkeydown = (e) => { if (e.key === 'Enter' && e.target === tile) preview(byKey(tile.dataset.key)); };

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
      setupDrag(tile);
    }
    return tile;
  }

  function setupDrag(tile) {
    tile.draggable = true;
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
      row.title = `${s.yearDir}: ${s.folders.map((f) => f.group).join(', ')}`;
      const text = document.createElement('span');
      text.textContent = `💡 ${s.place}: ${s.folders.length} carpetas en ${s.yearDir}`;
      const btn = document.createElement('button');
      btn.className = 'btn small';
      btn.textContent = 'Juntar';
      btn.onclick = () => merge(s.folders.slice(1), s.folders[0]);
      row.append(text, btn);
      box.append(row);
    }
  }

  /** Elige el tamaño más cómodo con el que caben todas las carpetas sin desplazarse. */
  function fit() {
    const body = $('orgBody');
    for (const size of ['l', 'm', 's', 'xs', 'xxs']) {
      body.dataset.size = size;
      if (body.scrollHeight <= body.clientHeight) break;
    }
  }
  window.addEventListener('resize', () => { if (!root.hidden) fit(); });

  /** Vista previa: hasta 12 fotos repartidas por toda la carpeta. */
  function preview(f) {
    const MAX = 12;
    $('folderTitle').textContent = `${ICON[f.type]} ${f.group}`;
    $('folderMeta').textContent = `${f.yearDir} · ${countText(f)} · ${dateRange(f.start, f.end)}`;
    const items = [...f.items].sort((a, b) => a.date - b.date);
    const step = Math.max(1, items.length / MAX);
    const box = $('folderPhotos');
    box.innerHTML = '';
    for (let i = 0; i < Math.min(MAX, items.length); i++) {
      const it = items[Math.floor(i * step)];
      const fig = document.createElement('figure');
      fig.title = `${it.path}\n${it.date.toLocaleString('es-ES')}`;
      const small = thumbCanvas(it.thumb, 160, 120);
      fig.append(small);
      if (it.kind === 'video') { const v = document.createElement('span'); v.textContent = '▶'; fig.append(v); }
      box.append(fig);
      sharpen(it, small);
    }
    $('btnFolderAll').textContent = `Ver la lista completa (${items.length})`;
    $('btnFolderAll').onclick = () => { $('dlgFolder').close(); opts.onView(f); };
    $('dlgFolder').showModal();
  }

  /** Cambia la miniatura por una versión más nítida leída del original (solo lectura). */
  async function sharpen(it, canvas) {
    if (it.kind !== 'photo' || !it.handle) return;
    try {
      const file = await it.handle.getFile();
      const bmp = (await isHeic(file))
        ? (await decodeHeic(file, 480)).bmp
        : await createImageBitmap(file, { resizeWidth: 480, resizeQuality: 'medium' });
      if (canvas.isConnected) canvas.replaceWith(thumbCanvas(bmp, 160, 120));
      bmp.close();
    } catch { /* formato que no se puede abrir: se queda la miniatura */ }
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
    fit();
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
  $('btnFolderClose').onclick = () => $('dlgFolder').close();
  $('orgNext').onclick = () => { close(); opts.onNext(); };

  return {
    open() { selected.clear(); root.hidden = false; $('orgBody').scrollTop = 0; render(); },
    close,
    /** Olvida el historial: se llama con cada análisis nuevo. */
    reset() { history = []; selected.clear(); close(); },
    get isOpen() { return !root.hidden; },
  };
}
