// Modo Demo: fotos de ejemplo dibujadas en el navegador, con fechas y GPS inventados.
// No se lee ni se copia ningún archivo real.

const PLACES = {
  london: { lat: 51.507, lon: -0.128, place: { city: 'Londres', county: 'Gran Londres', state: 'Inglaterra', country: 'Reino Unido' } },
  chamonix: { lat: 45.924, lon: 6.869, place: { city: 'Chamonix', county: 'Alta Saboya', state: 'Auvernia-Ródano-Alpes', country: 'Francia' } },
  annecy: { lat: 45.899, lon: 6.129, place: { city: 'Annecy', county: 'Alta Saboya', state: 'Auvernia-Ródano-Alpes', country: 'Francia' } },
  sevilla: { lat: 37.389, lon: -5.984, place: { city: 'Sevilla', county: 'Sevilla', state: 'Andalucía', country: 'España' } },
  // Casa ficticia de la demo (Zaragoza)
  home: { lat: 41.649, lon: -0.889 },
  home2: { lat: 41.62, lon: -0.95 },
};

export const DEMO_KEY_DATES = [{ type: 'Cumple', name: 'Lucía', day: 20, month: 4 }];
export const DEMO_HOME_ZONES = [{ name: 'Casa (demo)', lat: 41.649, lon: -0.889, radiusKm: 20 }];

export function demoPlaceFor(lat, lon) {
  let best = null, bd = Infinity;
  for (const p of Object.values(PLACES)) {
    if (!p.place) continue;
    const d = (p.lat - lat) ** 2 + (p.lon - lon) ** 2;
    if (d < bd) { bd = d; best = p.place; }
  }
  return best;
}

function rnd(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

function draw(style, r) {
  const w = 160, h = style === 'screen' ? 300 : 120;
  const c = new OffscreenCanvas(w, h);
  const g = c.getContext('2d');
  const grad = (stops) => { const l = g.createLinearGradient(0, 0, 0, h); stops.forEach((s, i) => l.addColorStop(i / (stops.length - 1), s)); return l; };
  if (style === 'city') {
    g.fillStyle = grad(['#8fb3d9', '#d7e3ef']); g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 14 + r() * 10) { const bh = 30 + r() * 60; g.fillStyle = `hsl(${210 + r() * 30},15%,${25 + r() * 20}%)`; g.fillRect(x, h - bh, 12 + r() * 8, bh); }
  } else if (style === 'mountain') {
    g.fillStyle = grad(['#5aa0e6', '#cfe6fb']); g.fillRect(0, 0, w, h);
    g.fillStyle = '#5d6b7a'; g.beginPath(); g.moveTo(0, h); g.lineTo(40 + r() * 20, 30); g.lineTo(90, h - 30); g.lineTo(120 + r() * 20, 20 + r() * 20); g.lineTo(w, h); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(120, 30); g.lineTo(110, 45); g.lineTo(132, 45); g.fill();
    g.fillStyle = '#3f7a46'; g.fillRect(0, h - 18, w, 18);
  } else if (style === 'sunset') {
    g.fillStyle = grad(['#2b1b4a', '#e8636b', '#ffc86b']); g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffe2a3'; g.beginPath(); g.arc(w / 2, h * 0.72, 18, 0, 7); g.fill();
    g.fillStyle = '#1d1530'; g.fillRect(0, h * 0.78, w, h);
  } else if (style === 'home') {
    g.fillStyle = grad(['#f1d9b5', '#c99d6b']); g.fillRect(0, 0, w, h);
    g.fillStyle = `hsl(${r() * 360},45%,55%)`; g.beginPath(); g.arc(50 + r() * 60, 60, 22, 0, 7); g.fill();
    g.fillStyle = '#7a5134'; g.fillRect(0, h - 25, w, 25);
  } else if (style === 'screen') {
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1e88e5'; g.fillRect(0, 0, w, 34);
    for (let y = 46; y < h - 10; y += 30) { g.fillStyle = '#e6e9ee'; g.fillRect(10, y, 40 + r() * 100, 20); }
  } else if (style === 'blurry') {
    g.filter = 'blur(6px)';
    g.fillStyle = grad(['#6b5a4a', '#2a221c']); g.fillRect(0, 0, w, h);
    g.fillStyle = '#c9a37a'; g.beginPath(); g.arc(80, 60, 30, 0, 7); g.fill();
  } else if (style === 'dark') {
    g.fillStyle = '#07070a'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#2a2a3a'; g.fillRect(60, 50, 30, 20);
  } else {
    g.fillStyle = grad(['#7ec8e3', '#1f6f99']); g.fillRect(0, 0, w, h);
    g.fillStyle = '#f0e2b6'; g.fillRect(0, h - 30, w, 30);
  }
  return c.transferToImageBitmap();
}

/** Crea ~80 elementos de ejemplo con la misma forma que los reales. */
export function makeDemoItems() {
  const r = rnd(42);
  const items = [];
  let id = 0;
  const add = (o) => { items.push({ id: `demo${id++}`, path: `Demo/${o.name}`, kind: 'photo', reasons: [], ...o }); };
  const day = (s, h) => new Date(new Date(s).getTime() + h * 3600e3);
  const jitter = (p) => ({ lat: p.lat + (r() - 0.5) * 0.03, lon: p.lon + (r() - 0.5) * 0.03 });

  for (let i = 0; i < 16; i++) add({ name: `IMG_${2100 + i}.JPG`, date: day('2026-03-10T09:00', i * 9), ...jitter(PLACES.london), thumb: draw('city', r) });
  for (let i = 0; i < 2; i++) add({ name: `VID_${300 + i}.MOV`, kind: 'video', date: day('2026-03-12T18:00', i * 20), ...jitter(PLACES.london), thumb: draw('city', r) });
  for (let i = 0; i < 6; i++) add({ name: `DSC0${450 + i}.JPG`, date: day('2026-03-11T11:00', i * 3), thumb: draw('city', r) }); // cámara sin GPS

  for (let i = 0; i < 14; i++) add({ name: `IMG_${3300 + i}.HEIC`, date: day('2026-07-03T08:00', i * 7), ...jitter(i % 2 ? PLACES.chamonix : PLACES.annecy), thumb: draw(i % 4 ? 'mountain' : 'sunset', r) });
  for (let i = 0; i < 3; i++) add({ name: `IMG_${3400 + i}.MOV`, kind: 'video', date: day('2026-07-04T12:00', i * 15), ...jitter(PLACES.chamonix), thumb: draw('mountain', r) });

  for (let i = 0; i < 8; i++) add({ name: `IMG_${1500 + i}.JPG`, date: day('2025-12-05T10:00', i * 6), ...jitter(PLACES.sevilla), thumb: draw(i % 3 ? 'city' : 'sunset', r) });

  for (let i = 0; i < 12; i++) add({ name: `IMG_${4000 + i}.JPG`, date: day('2026-01-15T17:00', i * 30), ...jitter(i % 2 ? PLACES.home : PLACES.home2), thumb: draw('home', r) });
  for (let i = 0; i < 5; i++) add({ name: `IMG_${2300 + i}.JPG`, date: day('2026-10-09T10:00', i * 6), ...jitter(PLACES.london), thumb: draw('city', r) }); // segunda visita a Londres
  for (let i = 0; i < 6; i++) add({ name: `IMG_${4200 + i}.JPG`, date: day('2026-04-20T16:00', i * 0.5), ...jitter(PLACES.home), thumb: draw('sunset', r) }); // cumpleaños
  for (let i = 0; i < 2; i++) add({ name: `VID_${4100 + i}.MP4`, kind: 'video', date: day('2026-04-20T17:00', i * 30), ...jitter(PLACES.home), thumb: draw('home', r) });

  for (let i = 0; i < 4; i++) add({ name: `IMG_${5000 + i}.JPG`, date: day('2026-08-15T12:00', i * 2), thumb: draw('beach', r) }); // sin GPS, sin pistas

  for (let i = 0; i < 6; i++) add({ name: `Screenshot_2026031${i}-101500.png`, date: day('2026-03-1' + i + 'T10:15', 0), thumb: draw('screen', r), toDelete: true, reasons: ['nombre de captura', 'PNG sin datos de cámara'] });
  for (let i = 0; i < 3; i++) add({ name: `IMG_${6000 + i}.JPG`, date: day('2026-07-05T21:00', i), ...jitter(PLACES.chamonix), thumb: draw('blurry', r), toDelete: true, reasons: ['movida o desenfocada'] });
  for (let i = 0; i < 2; i++) add({ name: `IMG_${6100 + i}.JPG`, date: day('2026-02-01T23:00', i), ...jitter(PLACES.home), thumb: draw('dark', r), toDelete: true, reasons: ['muy oscura'] });

  // Duplicados: copias de fotos de Londres en otra subcarpeta
  for (let i = 0; i < 4; i++) {
    const orig = items[i];
    items.push({ ...orig, id: `demo${id++}`, path: `Demo/Copias WhatsApp/${orig.name}`, dupOf: orig.path });
  }

  // Mezclar para que la pila no salga ordenada
  for (let i = items.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [items[i], items[j]] = [items[j], items[i]]; }
  return items;
}
