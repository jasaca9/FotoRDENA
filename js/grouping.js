// Lógica pura de agrupación (sin acceso a archivos ni red) para poder probarla.
// Cada "item" tiene: { id, kind: 'photo'|'video', date: Date, lat?, lon?, toDelete?: bool }

import { FOLDERS, MONTHS } from './config.js';

const HOUR = 3600 * 1000;

export function haversineKm(a, b) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function hasGps(item) {
  return Number.isFinite(item.lat) && Number.isFinite(item.lon);
}

export function isHome(item, settings) {
  if (!hasGps(item)) return false;
  return settings.homeZones.some((z) => haversineKm(item, z) <= z.radiusKm);
}

export function monthName(date) {
  return MONTHS[date.getMonth()];
}

export function shortYear(date) {
  return String(date.getFullYear()).slice(-2);
}

const DAY = 24 * HOUR;

/**
 * Fechas clave (cumpleaños, aniversarios...). Si la foto se hizo ese día (± margen),
 * devuelve { label, year }: la carpeta será p. ej. "Cumple Lucía 2026".
 * keyDates: [{ type: 'Cumple', name: 'Lucía', day: 14, month: 5 }]
 */
export function matchKeyDate(date, keyDates = [], marginDays = 0) {
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const t = startOfDay(date);
  for (const k of keyDates) {
    if (!k || !k.name || !(k.day >= 1 && k.day <= 31) || !(k.month >= 1 && k.month <= 12)) continue;
    for (const y of [date.getFullYear() - 1, date.getFullYear(), date.getFullYear() + 1]) {
      const kd = new Date(y, k.month - 1, k.day).getTime();
      if (Math.abs(Math.round((t - kd) / DAY)) <= marginDays) {
        return { label: `${(k.type || 'Cumple').trim()} ${k.name.trim()} ${y}`, year: y };
      }
    }
  }
  return null;
}

/**
 * Clasifica los items en grupos.
 * Devuelve { assignments: Map<id, {type, groupKey}>, trips: Trip[] }
 *   type: 'delete' | 'keydate' | 'home' | 'trip' | 'noplace'
 *   Trip: { key, items: item[], start: Date, end: Date }
 */
export function groupItems(items, settings) {
  const assignments = new Map();
  const sorted = [...items].sort((a, b) => a.date - b.date);

  // Regla 4: capturas y mala calidad primero, no participan en los viajes.
  // Fechas clave (cumpleaños...): tienen prioridad sobre casa y viajes.
  const candidates = [];
  for (const it of sorted) {
    if (it.toDelete) { assignments.set(it.id, { type: 'delete' }); continue; }
    const kd = matchKeyDate(it.date, settings.keyDates, settings.keyDateMarginDays || 0);
    if (kd) { assignments.set(it.id, { type: 'keydate', label: kd.label, year: kd.year }); continue; }
    candidates.push(it);
  }

  // Línea temporal de items con GPS: casa o fuera.
  const gpsItems = candidates.filter(hasGps);
  const trips = [];
  let current = null;
  let last = null;

  for (const it of gpsItems) {
    if (isHome(it, settings)) {
      assignments.set(it.id, { type: 'home' });
      current = null; // volver a casa cierra el viaje
      last = null;
      continue;
    }
    let startNew = !current;
    if (current && last) {
      const gapH = (it.date - last.date) / HOUR;
      const jumpKm = haversineKm(it, last);
      if (gapH > settings.tripMaxGapDays * 24) startNew = true;
      else if (gapH > settings.tripGapHours && jumpKm > settings.tripSamePlaceKm) startNew = true;
      else if (jumpKm > settings.tripJumpKm && gapH > settings.tripJumpGapHours) startNew = true;
    }
    if (startNew) {
      current = { key: `trip${trips.length}`, items: [], start: it.date, end: it.date };
      trips.push(current);
    }
    current.items.push(it);
    current.end = it.date;
    last = it;
    assignments.set(it.id, { type: 'trip', groupKey: current.key });
  }

  // Regla 7: items sin GPS -> por cercanía en el tiempo a items con GPS.
  const margin = settings.noGpsMatchHours * HOUR;
  const located = gpsItems.map((g) => ({ g, a: assignments.get(g.id) }));
  for (const it of candidates) {
    if (hasGps(it)) continue;
    // 1) dentro del intervalo de un viaje (con margen)
    const trip = trips.find((t) => it.date >= t.start - margin && it.date <= t.end.getTime() + margin);
    if (trip) {
      trip.items.push(it);
      assignments.set(it.id, { type: 'trip', groupKey: trip.key });
      continue;
    }
    // 2) foto con GPS más cercana en el tiempo, si está dentro del margen
    let best = null;
    for (const l of located) {
      const d = Math.abs(l.g.date - it.date);
      if (d <= margin && (!best || d < best.d)) best = { d, a: l.a };
    }
    if (best && best.a.type === 'home') {
      assignments.set(it.id, { type: 'home' });
      continue;
    }
    assignments.set(it.id, { type: 'noplace' });
  }

  return { assignments, trips };
}

/**
 * Elige el nombre de un viaje a partir de los lugares (geocodificación inversa)
 * de sus fotos. places: [{ city, county, state, country }] (uno por foto con GPS)
 * Sube de nivel (ciudad -> provincia -> región -> país) hasta que un único
 * nombre cubre la mayoría de las fotos.
 */
export function chooseTripName(places, threshold = 0.75) {
  const valid = places.filter(Boolean);
  if (!valid.length) return null;
  for (const level of ['city', 'county', 'state', 'country']) {
    const counts = new Map();
    for (const p of valid) {
      const v = p[level];
      if (v) counts.set(v, (counts.get(v) || 0) + 1);
    }
    if (!counts.size) continue;
    const [top, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (n / valid.length >= threshold) return top;
  }
  // Varios países: los dos más frecuentes
  const counts = new Map();
  for (const p of valid) if (p.country) counts.set(p.country, (counts.get(p.country) || 0) + 1);
  const tops = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map((e) => e[0]);
  return tops.length ? tops.join('-') : null;
}

/** Limpia un texto para usarlo como nombre de carpeta. */
export function safeFolderName(name) {
  return String(name)
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60) || 'Lugar';
}

/**
 * Construye la ruta relativa de destino de cada item.
 * tripNames: Map<tripKey, string|null>
 * Devuelve Map<id, string[]> (segmentos de carpeta, sin el nombre de archivo)
 */
export function buildPaths(items, grouping, tripNames) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const paths = new Map();
  const kindFolder = (it) => (it.kind === 'video' ? FOLDERS.videos : FOLDERS.photos);

  // Nombre de carpeta de cada viaje (año = año de inicio del viaje, para no partirlo)
  const tripFolder = new Map();
  const used = new Map(); // `${year}/${name}` -> veces
  for (const t of grouping.trips) {
    const base = safeFolderName(tripNames.get(t.key) || 'Viaje');
    let name = `${base}_${monthName(t.start)}_${shortYear(t.start)}`;
    const year = t.start.getFullYear();
    const k = `${year}/${name}`;
    const n = (used.get(k) || 0) + 1;
    used.set(k, n);
    if (n > 1) name = `${name} (${n})`;
    tripFolder.set(t.key, { year, name });
  }

  for (const [id, a] of grouping.assignments) {
    const it = byId.get(id);
    const year = it.date.getFullYear();
    const yearDir = `${FOLDERS.yearPrefix}${year}`;
    switch (a.type) {
      case 'delete':
        paths.set(id, [yearDir, FOLDERS.toDelete]);
        break;
      case 'keydate':
        paths.set(id, [`${FOLDERS.yearPrefix}${a.year}`, safeFolderName(a.label), kindFolder(it)]);
        break;
      case 'home':
        paths.set(id, [yearDir, FOLDERS.home, kindFolder(it)]);
        break;
      case 'trip': {
        const tf = tripFolder.get(a.groupKey);
        paths.set(id, [`${FOLDERS.yearPrefix}${tf.year}`, tf.name, kindFolder(it)]);
        break;
      }
      default:
        paths.set(id, [yearDir, `${FOLDERS.noPlace}_${monthName(it.date)}_${shortYear(it.date)}`, kindFolder(it)]);
    }
  }
  return paths;
}
