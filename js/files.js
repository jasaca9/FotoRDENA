// Acceso a carpetas: recorrer el origen (solo lectura) y copiar al destino.
// El ORIGEN se abre en modo lectura: la app no puede modificarlo aunque quisiera.
import { kindOf } from './metadata.js';

export const supportsFolders = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window;

export async function pickFolder(mode, id) {
  return window.showDirectoryPicker({ mode, id });
}

/**
 * Recorre una carpeta y sus subcarpetas. Devuelve [{ file, path }] de fotos y vídeos.
 * skip: carpeta a ignorar (p. ej. el destino si está dentro del origen).
 */
export async function scanFolder(dir, { skip, onProgress } = {}) {
  const out = [];
  async function walk(handle, prefix) {
    for await (const entry of handle.values()) {
      if (entry.name.startsWith('.')) continue;
      if (entry.kind === 'directory') {
        if (skip && (await entry.isSameEntry(skip))) continue;
        await walk(entry, `${prefix}${entry.name}/`);
      } else if (kindOf(entry.name)) {
        out.push({ handle: entry, path: `${prefix}${entry.name}` });
        if (out.length % 50 === 0) onProgress?.(out.length);
      }
    }
  }
  await walk(dir, '');
  onProgress?.(out.length);
  return out;
}

/** Huella para detectar duplicados (SHA-256). Los archivos grandes se resumen con inicio+final+tamaño. */
export async function fingerprint(file) {
  const LIMIT = 64 * 1024 * 1024;
  let buf;
  if (file.size <= LIMIT) {
    buf = await file.arrayBuffer();
  } else {
    const part = 4 * 1024 * 1024;
    const head = await file.slice(0, part).arrayBuffer();
    const tail = await file.slice(file.size - part).arrayBuffer();
    const size = new TextEncoder().encode(String(file.size));
    const all = new Uint8Array(head.byteLength + tail.byteLength + size.length);
    all.set(new Uint8Array(head), 0);
    all.set(new Uint8Array(tail), head.byteLength);
    all.set(size, head.byteLength + tail.byteLength);
    buf = all.buffer;
  }
  const hash = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function getDir(root, segments, cache) {
  let dir = root;
  let key = '';
  for (const seg of segments) {
    key += `/${seg}`;
    if (!cache.has(key)) cache.set(key, await dir.getDirectoryHandle(seg, { create: true }));
    dir = cache.get(key);
  }
  return dir;
}

async function existing(dir, name) {
  try { return await (await dir.getFileHandle(name)).getFile(); } catch { return null; }
}

function withSuffix(name, n) {
  const i = name.lastIndexOf('.');
  return i < 0 ? `${name} (${n})` : `${name.slice(0, i)} (${n})${name.slice(i)}`;
}

/**
 * Copia un archivo al destino. Nunca sobrescribe:
 *  - si ya existe un archivo con el mismo nombre y tamaño, se considera ya copiado (se salta);
 *  - si existe otro distinto con el mismo nombre, se añade " (2)", " (3)"...
 * Devuelve { status: 'copied'|'skipped', name }
 */
export async function copyFile(destRoot, segments, file, dirCache) {
  const dir = await getDir(destRoot, segments, dirCache);
  let name = file.name;
  for (let n = 2; ; n++) {
    const ex = await existing(dir, name);
    if (!ex) break;
    if (ex.size === file.size) return { status: 'skipped', name };
    name = withSuffix(file.name, n);
  }
  const fh = await dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  try {
    await file.stream().pipeTo(w);
  } catch (e) {
    try { await w.abort(); } catch { /* ignorar */ }
    try { await dir.removeEntry(name); } catch { /* copia parcial que solo se crea en el destino */ }
    throw e;
  }
  return { status: 'copied', name };
}
