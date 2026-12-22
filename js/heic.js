// Fotos HEIC (las de los iPhone y algunos Samsung). Chrome y Edge no las abren,
// así que se descodifican aquí mismo, en el ordenador, con libheif.
const MAX_WORKERS = Math.min(3, Math.max(1, (globalThis.navigator?.hardwareConcurrency || 2) - 1));
const BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1']);
const pool = [];
const queue = [];
let nextId = 1;

/** Mira el contenido y no la extensión: hay HEIC llamados .JPG y JPG llamados .HEIC. */
export async function isHeic(file) {
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const text = String.fromCharCode(...b);
  return text.slice(4, 8) === 'ftyp' && BRANDS.has(text.slice(8, 12));
}

/**
 * Devuelve { bmp, w, h, embedded }: imagen reducida a maxSide, tamaño real de la foto y si se usó la
 * miniatura incrustada (solo se acepta si mide al menos minSide). Falla si no se puede abrir.
 */
export function decodeHeic(file, maxSide, minSide = maxSide * 0.6) {
  return new Promise((resolve, reject) => {
    queue.push({ id: nextId++, file, maxSide, minSide, resolve, reject });
    pump();
  });
}

function pump() {
  while (queue.length) {
    let slot = pool.find((s) => !s.job);
    if (!slot) {
      if (pool.length >= MAX_WORKERS) return;
      slot = start();
    }
    slot.job = queue.shift();
    const { id, file, maxSide, minSide } = slot.job;
    slot.worker.postMessage({ id, file, maxSide, minSide });
  }
}

function start() {
  const slot = { worker: new Worker(new URL('./heic-worker.js', import.meta.url)), job: null };
  const finish = (fn) => { const job = slot.job; slot.job = null; if (job) fn(job); pump(); };
  // Tras un fallo se cierra el worker: libheif puede haber quedado en mal estado
  const drop = (msg) => {
    slot.worker.terminate();
    pool.splice(pool.indexOf(slot), 1);
    finish((job) => job.reject(new Error(msg)));
  };
  slot.worker.onmessage = ({ data }) => (data.error ? drop(data.error) : finish((job) => job.resolve(data)));
  slot.worker.onerror = (e) => { e.preventDefault(); drop(e.message || 'no se pudo cargar el descodificador HEIC'); };
  pool.push(slot);
  return slot;
}
