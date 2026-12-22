// Operaciones sobre las carpetas propuestas (juntar, renombrar, sugerir), sin interfaz.
// Cada archivo lleva su carpeta en item.segments = [año, grupo, 'FOTOS'|'VIDEOS'?].
import { MONTHS } from './config.js';
import { safeFolderName } from './grouping.js';

const MERGEABLE = new Set(['trip', 'keydate', 'home', 'noplace']);
export const isMergeableType = (type) => MERGEABLE.has(type);

export const folderKey = (item) => item.segments.slice(0, 2).join('/');

/** Agrupa los archivos (sin duplicados) por carpeta, ordenadas por año y fecha. */
export function listFolders(items) {
  const map = new Map();
  for (const it of items) {
    if (it.dupOf || !it.segments) continue;
    const key = folderKey(it);
    let f = map.get(key);
    if (!f) {
      f = { key, yearDir: it.segments[0], group: it.segments[1], type: it.type, items: [], photos: 0, videos: 0, start: it.date, end: it.date };
      map.set(key, f);
    }
    f.items.push(it);
    if (it.kind === 'video') f.videos++; else f.photos++;
    if (it.date < f.start) f.start = it.date;
    if (it.date > f.end) f.end = it.date;
  }
  return [...map.values()].sort((a, b) => a.yearDir.localeCompare(b.yearDir) || a.start - b.start);
}

const PLACE_RE = new RegExp(`^(.+)_(?:${MONTHS.join('|')})_\\d{2}(?: \\(\\d+\\))?$`, 'i');

/** "Londres_Marzo_26 (2)" -> "Londres"; null si el nombre no sigue ese patrón. */
export function placeOf(name) {
  const m = name.match(PLACE_RE);
  return m ? m[1] : null;
}

/** Lugares que aparecen en varias carpetas del mismo año: [{ place, yearDir, folders }] */
export function suggestMerges(folders) {
  const groups = new Map();
  for (const f of folders) {
    if (f.type !== 'trip') continue;
    const place = placeOf(f.group);
    if (!place || place === 'Viaje') continue; // «Viaje»: sitio desconocido, pueden ser lugares distintos
    const k = `${f.yearDir}/${place.toLowerCase()}`;
    if (!groups.has(k)) groups.set(k, { place, yearDir: f.yearDir, folders: [] });
    groups.get(k).folders.push(f);
  }
  return [...groups.values()].filter((g) => g.folders.length > 1);
}

/** Junta varias carpetas en `target` (conserva su año, nombre y tipo). */
export function mergeFolders(sources, target) {
  for (const src of sources) {
    if (src.key === target.key) continue;
    for (const it of src.items) {
      it.segments = [target.yearDir, target.group, ...it.segments.slice(2)];
      it.type = target.type;
    }
  }
}

/**
 * Cambia el nombre de una carpeta. Devuelve:
 *  { status: 'same' | 'empty' | 'renamed' | 'conflict', name, existing? }
 * Con 'conflict' no cambia nada (ya existe otra carpeta con ese nombre en ese año).
 */
export function renameFolder(folders, folder, rawName) {
  if (!rawName.trim()) return { status: 'empty' };
  const name = safeFolderName(rawName);
  if (name === folder.group) return { status: 'same', name };
  const existing = folders.find((f) => f.key !== folder.key && f.yearDir === folder.yearDir && f.group.toLowerCase() === name.toLowerCase());
  if (existing) return { status: 'conflict', name, existing };
  for (const it of folder.items) it.segments = [folder.yearDir, name, ...it.segments.slice(2)];
  return { status: 'renamed', name };
}

/** Copia del estado de carpetas para poder deshacer. */
export const snapshotFolders = (items) => items.map((it) => [it, it.segments, it.type]);
export function restoreFolders(snap) {
  for (const [it, segments, type] of snap) { it.segments = segments; it.type = type; }
}
