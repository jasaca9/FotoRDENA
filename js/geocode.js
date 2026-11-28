// Nombres de lugar a partir de coordenadas, con OpenStreetMap (Nominatim).
// Solo se envían coordenadas (redondeadas), nunca fotos. Máximo 1 consulta por segundo
// (política de uso de Nominatim) y caché en el navegador para no repetir consultas.

const CACHE_KEY = 'fotordena.geocache.v1';
let cache = {};
try { cache = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}'); } catch { cache = {}; }

function saveCache() {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); } catch { /* lleno o bloqueado */ }
}

let lastCall = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ~1 km de precisión: suficiente para saber la ciudad y protege la privacidad
const keyOf = (lat, lon) => `${lat.toFixed(2)},${lon.toFixed(2)}`;

export async function reverseGeocode(lat, lon) {
  const key = keyOf(lat, lon);
  if (key in cache) return cache[key];
  const wait = 1100 - (Date.now() - lastCall);
  if (wait > 0) await sleep(wait);
  lastCall = Date.now();
  const [la, lo] = key.split(',');
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&accept-language=es&lat=${la}&lon=${lo}`;
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const j = await res.json();
    const a = j.address || {};
    const place = {
      city: a.city || a.town || a.village || a.municipality || a.hamlet || null,
      county: a.province || a.county || a.state_district || null,
      state: a.state || a.region || null,
      country: a.country || null,
    };
    cache[key] = place;
    saveCache();
    return place;
  } catch {
    return null; // sin internet: se usará un nombre genérico
  }
}

/**
 * Lugares de un viaje: consulta unos pocos puntos representativos (máx. maxPoints)
 * y devuelve un lugar por cada foto con GPS (el del punto consultado más cercano).
 */
export async function placesForTrip(items, maxPoints = 12, onStep) {
  const gps = items.filter((i) => Number.isFinite(i.lat));
  if (!gps.length) return [];
  const cells = new Map(); // celda de ~10 km -> items
  for (const it of gps) {
    const k = `${it.lat.toFixed(1)},${it.lon.toFixed(1)}`;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(it);
  }
  let groups = [...cells.values()].sort((a, b) => b.length - a.length);
  const sampled = groups.slice(0, maxPoints);
  const placeOfCell = [];
  for (const g of sampled) {
    placeOfCell.push({ lat: g[0].lat, lon: g[0].lon, place: await reverseGeocode(g[0].lat, g[0].lon) });
    onStep?.();
  }
  // Las celdas no consultadas toman el lugar consultado más próximo
  return gps.map((it) => {
    let best = null, bd = Infinity;
    for (const p of placeOfCell) {
      const d = (p.lat - it.lat) ** 2 + (p.lon - it.lon) ** 2;
      if (d < bd) { bd = d; best = p; }
    }
    return best?.place || null;
  });
}

/** Busca un lugar por nombre (para las zonas de casa en Ajustes). Devuelve { lat, lon, label } o null. */
export async function searchPlace(text) {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=es&q=${encodeURIComponent(text)}`;
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const [first] = await res.json();
    if (!first) return null;
    return { lat: +(+first.lat).toFixed(4), lon: +(+first.lon).toFixed(4), label: first.display_name };
  } catch {
    return null;
  }
}
