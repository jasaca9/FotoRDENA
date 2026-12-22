// Regla 4: detección de capturas de pantalla y fotos de mala calidad (modo estricto).
// También genera la miniatura que se usa en la animación.
import exifr from './vendor/exifr.mjs';
import { extOf } from './metadata.js';
import { isHeic, decodeHeic } from './heic.js';

const SCREENSHOT_NAME = /(screenshot|screen[ _-]?shot|captura|pantallazo|screen[ _-]?capture|scrnshot|snip|recorte|whatsapp image .*\.png)/i;
const SCREENSHOT_SOFTWARE = /(screenshot|screen|captura)/i;

// Resoluciones de pantalla habituales (ancho x alto en orientación vertical u horizontal)
const SCREEN_SIZES = new Set([
  // ordenadores
  '1280x720', '1280x800', '1366x768', '1440x900', '1536x864', '1600x900', '1680x1050', '1920x1080',
  '1920x1200', '2048x1152', '2560x1080', '2560x1440', '2560x1600', '2880x1800', '3024x1964', '3440x1440',
  '3456x2234', '3840x2160', '5120x2880', '2736x1824', '2880x1920', '2256x1504', '1280x1024', '1024x768',
  // móviles (vertical)
  '750x1334', '828x1792', '1080x1920', '1080x2340', '1080x2400', '1080x2280', '1080x2160', '1125x2436',
  '1170x2532', '1179x2556', '1242x2208', '1242x2688', '1284x2778', '1290x2796', '1206x2622', '1320x2868',
  '1440x2560', '1440x3040', '1440x3088', '1440x3120', '1440x3200', '720x1280', '720x1600', '1644x3840',
  '1080x2408', '1080x2412', '1220x2712', '1260x2800', '1236x2676',
  // tablets
  '1536x2048', '1620x2160', '1640x2360', '1668x2224', '1668x2388', '2048x2732', '1600x2560', '1200x1920',
]);

function isScreenSize(w, h) {
  if (!w || !h) return false;
  return SCREEN_SIZES.has(`${w}x${h}`) || SCREEN_SIZES.has(`${h}x${w}`);
}

/** Proporción típica de pantalla de móvil moderno (alargada, ~19.5:9 a 20:9). */
function isPhoneScreenRatio(w, h) {
  const r = Math.max(w, h) / Math.min(w, h);
  return r > 2.0 && r < 2.25;
}

/**
 * Abre la foto: { bmp, w, h, embedded } o null. En HEIC basta la miniatura incrustada (embedded),
 * salvo que se pida la foto entera (full).
 */
async function decode(file, full = false) {
  try {
    const bmp = await createImageBitmap(file);
    return { bmp, w: bmp.width, h: bmp.height, embedded: false };
  } catch { /* el navegador no la abre */ }
  try {
    if (await isHeic(file)) return await decodeHeic(file, Infinity, full ? Infinity : 256);
  } catch (e) { console.debug('HEIC que no se puede abrir:', file.name, e); }
  return null;
}

/** Estadísticas sobre una versión de 256 px. */
function statsOf({ bmp }) {
  const s = Math.min(1, 256 / Math.max(bmp.width, bmp.height));
  const { c, ctx } = toCanvas(bmp, bmp.width * s, bmp.height * s);
  return imageStats(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
}

function toCanvas(bmp, w, h) {
  const c = new OffscreenCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return { c, ctx };
}

/** Estadísticas de la imagen reducida: nitidez, brillo, saturación y "colores planos". */
export function imageStats(data, w, h) {
  const n = w * h;
  const gray = new Float32Array(n);
  let sum = 0, dark = 0, bright = 0, satSum = 0;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const r = data[p], g = data[p + 1], b = data[p + 2];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    gray[i] = y; sum += y;
    if (y < 18) dark++;
    if (y > 245) bright++;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    satSum += mx ? (mx - mn) / mx : 0;
  }
  // Varianza del laplaciano (nitidez) y proporción de píxeles idénticos a su vecino (colores planos)
  // Se calcula por zonas (rejilla 4x4): una foto nítida tiene al menos una zona nítida
  // (el sujeto, el horizonte...) aunque el resto sea cielo liso.
  const T = 4;
  const tSum = new Float64Array(T * T), tSq = new Float64Array(T * T), tCnt = new Float64Array(T * T);
  let cnt = 0, flat = 0;
  for (let y = 1; y < h - 1; y++) {
    const ty = Math.min(T - 1, Math.floor((y * T) / h));
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - w] - gray[i + w];
      const t = ty * T + Math.min(T - 1, Math.floor((x * T) / w));
      tSum[t] += lap; tSq[t] += lap * lap; tCnt[t]++;
      cnt++;
      if (Math.abs(gray[i] - gray[i + 1]) < 0.5) flat++;
    }
  }
  let sharpMax = 0;
  for (let t = 0; t < T * T; t++) {
    if (!tCnt[t]) continue;
    const m = tSum[t] / tCnt[t];
    sharpMax = Math.max(sharpMax, tSq[t] / tCnt[t] - m * m);
  }
  return {
    mean: sum / n,
    darkRatio: dark / n,
    brightRatio: bright / n,
    saturation: satSum / n,
    sharpness: sharpMax,
    flatRatio: cnt ? flat / cnt : 0,
  };
}

/** Motivos para mandar la foto a «FOTOS PARA BORRAR» (regla 4, modo estricto). */
function judge(file, meta, stats, w, h) {
  const reasons = [];
  const hasCamera = !!(meta.make || meta.model);

  // --- Capturas de pantalla ---
  if (SCREENSHOT_NAME.test(file.name)) reasons.push('nombre de captura');
  if (meta.software && SCREENSHOT_SOFTWARE.test(meta.software)) reasons.push('creada por herramienta de captura');
  if (meta.userComment && /screenshot/i.test(meta.userComment)) reasons.push('marcada como captura');
  if (!hasCamera) {
    if (isScreenSize(w, h)) reasons.push('tamaño de pantalla');
    else if (extOf(file.name) === 'png') reasons.push('PNG sin datos de cámara');
    else if (w && h && isPhoneScreenRatio(w, h)) reasons.push('proporción de pantalla de móvil');
    else if (stats && stats.flatRatio > 0.55) reasons.push('zonas de color plano, sin cámara');
  }

  // --- Mala calidad (modo estricto) ---
  if (w && h && w * h < 640 * 480) reasons.push('resolución muy baja');
  if (stats) {
    if (stats.mean < 35 || stats.darkRatio > 0.7) reasons.push('muy oscura');
    if (stats.mean > 225 || stats.brightRatio > 0.6) reasons.push('quemada');
    // Umbral estricto (regla 4: ante la duda, a «FOTOS PARA BORRAR»). Las capturas planas ya se detectan arriba.
    if (stats.sharpness < 80 && !reasons.length) reasons.push('movida o desenfocada');
  }
  return reasons;
}

/**
 * Analiza una foto. Devuelve { thumb: ImageBitmap|null, toDelete: bool, reasons: string[], stats }
 * meta: metadatos de readPhotoMeta.
 */
export async function analyzePhoto(file, meta) {
  let thumb = null;
  let stats = null;
  let w = meta.width, h = meta.height;

  let dec = await decode(file);
  if (dec) {
    w = dec.w; h = dec.h;
    stats = statsOf(dec);
    // La miniatura de un HEIC da menos nitidez que la foto: solo vale para darla por buena.
    // Si parece mala, se abre entera y se juzga igual que un JPG.
    if (dec.embedded && judge(file, meta, stats, w, h).length) {
      const full = await decode(file, true);
      if (full) { dec.bmp.close(); dec = full; stats = statsOf(dec); }
    }
    // Miniatura para la animación
    const s = Math.min(1, 160 / Math.max(dec.bmp.width, dec.bmp.height));
    thumb = toCanvas(dec.bmp, dec.bmp.width * s, dec.bmp.height * s).c.transferToImageBitmap();
    dec.bmp.close();
  } else {
    // Formatos que no se pueden abrir: probar con la miniatura JPG incrustada
    try {
      const buf = await exifr.thumbnail(file);
      if (buf) thumb = await createImageBitmap(new Blob([buf], { type: 'image/jpeg' }));
    } catch { /* sin miniatura */ }
  }

  const reasons = judge(file, meta, stats, w, h);
  return { thumb, toDelete: reasons.length > 0, reasons, stats, width: w, height: h };
}
