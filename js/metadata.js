// Lectura de metadatos: fecha de captura, GPS y datos de cámara.
import exifr from './vendor/exifr.mjs';
import { IMAGE_EXT, VIDEO_EXT } from './config.js';

export function extOf(name) {
  const i = name.lastIndexOf('.');
  return i < 0 ? '' : name.slice(i + 1).toLowerCase();
}

export function kindOf(name) {
  const e = extOf(name);
  if (IMAGE_EXT.includes(e)) return 'photo';
  if (VIDEO_EXT.includes(e)) return 'video';
  return null;
}

/** Fecha deducida del nombre del archivo (IMG_20260315_143022, 2026-03-15 14.30.22, etc.). */
export function dateFromName(name) {
  const m = name.match(/(20\d{2}|19\d{2})[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])(?:[-_ T.]?([01]\d|2[0-3])[-_.:]?([0-5]\d)[-_.:]?([0-5]\d))?/);
  if (!m) return null;
  const [, y, mo, d, h = '12', mi = '00', s = '00'] = m;
  const date = new Date(+y, +mo - 1, +d, +h, +mi, +s);
  return isNaN(date) ? null : date;
}

/** Lee metadatos de una foto. */
export async function readPhotoMeta(file) {
  const out = { date: null, lat: null, lon: null, make: null, model: null, width: null, height: null, software: null };
  try {
    const t = await exifr.parse(file, {
      tiff: true, exif: true, gps: true, ifd1: false, xmp: false, icc: false, iptc: false,
      pick: ['DateTimeOriginal', 'CreateDate', 'ModifyDate', 'Make', 'Model', 'Software',
        'ExifImageWidth', 'ExifImageHeight', 'ImageWidth', 'ImageHeight', 'latitude', 'longitude',
        'GPSLatitude', 'GPSLongitude', 'GPSLatitudeRef', 'GPSLongitudeRef', 'UserComment'],
    });
    if (t) {
      const d = t.DateTimeOriginal || t.CreateDate;
      if (d instanceof Date && !isNaN(d)) out.date = d;
      if (Number.isFinite(t.latitude) && Number.isFinite(t.longitude) && !(t.latitude === 0 && t.longitude === 0)) {
        out.lat = t.latitude; out.lon = t.longitude;
      }
      out.make = t.Make || null;
      out.model = t.Model || null;
      out.software = t.Software || null;
      out.userComment = typeof t.UserComment === 'string' ? t.UserComment : null;
      out.width = t.ExifImageWidth || t.ImageWidth || null;
      out.height = t.ExifImageHeight || t.ImageHeight || null;
    }
  } catch { /* sin EXIF legible */ }
  return out;
}

// ---------- Vídeos MP4 / MOV / 3GP ----------

const MAC_EPOCH = Date.UTC(1904, 0, 1);

async function readBytes(file, start, len) {
  return new Uint8Array(await file.slice(start, start + len).arrayBuffer());
}

function u32(b, o) { return ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3]; }
function type4(b, o) { return String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]); }

/** Busca el átomo 'moov' recorriendo los átomos de primer nivel. */
async function findMoov(file) {
  let pos = 0;
  for (let guard = 0; pos + 8 <= file.size && guard < 1000; guard++) {
    const h = await readBytes(file, pos, 16);
    let size = u32(h, 0);
    const type = type4(h, 4);
    let header = 8;
    if (size === 1) { size = Number((BigInt(u32(h, 8)) << 32n) + BigInt(u32(h, 12))); header = 16; }
    else if (size === 0) size = file.size - pos;
    if (size < header) return null;
    if (type === 'moov') {
      if (size > 64 * 1024 * 1024) return null;
      return readBytes(file, pos, size);
    }
    pos += size;
  }
  return null;
}

/** Parsea coordenadas ISO 6709, p. ej. "+40.4168-003.7038+650.000/" */
export function parseIso6709(s) {
  const m = s.match(/([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)/);
  if (!m) return null;
  const lat = parseFloat(m[1]); const lon = parseFloat(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  if (lat === 0 && lon === 0) return null;
  return { lat, lon };
}

export function parseMoov(moov) {
  const out = { date: null, lat: null, lon: null, duration: null };
  const text = new TextDecoder('latin1');
  // mvhd: fecha de creación y duración
  for (let i = 0; i < moov.length - 32; i++) {
    if (moov[i + 4] === 0x6d && type4(moov, i + 4) === 'mvhd') {
      const v = moov[i + 8];
      let created, timescale, duration;
      if (v === 1) {
        created = Number((BigInt(u32(moov, i + 12)) << 32n) + BigInt(u32(moov, i + 16)));
        timescale = u32(moov, i + 28);
        duration = Number((BigInt(u32(moov, i + 32)) << 32n) + BigInt(u32(moov, i + 36)));
      } else {
        created = u32(moov, i + 12);
        timescale = u32(moov, i + 20);
        duration = u32(moov, i + 24);
      }
      if (created > 0) {
        const d = new Date(MAC_EPOCH + created * 1000);
        if (d.getFullYear() > 1990 && d.getTime() < Date.now() + 86400000) out.date = d;
      }
      if (timescale) out.duration = duration / timescale;
      break;
    }
  }
  // GPS: átomo ©xyz (Android/iPhone) o clave com.apple.quicktime.location.ISO6709
  const str = text.decode(moov);
  const xyz = str.indexOf('©xyz');
  if (xyz >= 0) {
    const c = parseIso6709(str.slice(xyz + 4, xyz + 60));
    if (c) Object.assign(out, c);
  }
  if (out.lat === null) {
    const m = str.match(/[+-]\d{1,2}\.\d+[+-]\d{1,3}\.\d+(?:[+-]\d+(?:\.\d+)?)?\//);
    if (m) { const c = parseIso6709(m[0]); if (c) Object.assign(out, c); }
  }
  // iPhone guarda también la fecha local: com.apple.quicktime.creationdate "2026-03-15T14:30:22+0100"
  const cd = str.match(/(20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{4})/);
  if (cd) {
    const d = new Date(cd[1].replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
    if (!isNaN(d)) out.date = d;
  }
  return out;
}

export async function readVideoMeta(file) {
  const out = { date: null, lat: null, lon: null, duration: null };
  const e = extOf(file.name);
  if (!['mp4', 'mov', 'm4v', '3gp'].includes(e)) return out;
  try {
    const moov = await findMoov(file);
    if (moov) Object.assign(out, parseMoov(moov));
  } catch { /* formato no reconocido */ }
  return out;
}

/** Metadatos completos de un archivo, con la fecha de respaldo resuelta. */
export async function readMeta(file, kind) {
  const meta = kind === 'video' ? await readVideoMeta(file) : await readPhotoMeta(file);
  meta.dateSource = 'metadatos';
  if (!meta.date) {
    const fromName = dateFromName(file.name);
    if (fromName) { meta.date = fromName; meta.dateSource = 'nombre'; }
    else { meta.date = new Date(file.lastModified); meta.dateSource = 'archivo'; }
  }
  return meta;
}
