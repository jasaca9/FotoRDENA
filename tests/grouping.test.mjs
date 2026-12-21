import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupItems, buildPaths, chooseTripName, isHome, matchKeyDate } from '../js/grouping.js';
import { DEFAULT_SETTINGS } from '../js/config.js';

const HOME_A = { lat: 40.4168, lon: -3.7038 }; // zonas de prueba
const HOME_B = { lat: 40.3, lon: -3.8 };
const S = { ...DEFAULT_SETTINGS, homeZones: [
  { name: 'Casa A', ...HOME_A, radiusKm: 20 },
  { name: 'Casa B', ...HOME_B, radiusKm: 20 },
] };
const d = (s) => new Date(s);
const LONDON = { lat: 51.5074, lon: -0.1278 };
const HOME_A_PT = HOME_A;
const HOME_B_PT = { lat: 40.31, lon: -3.79 };
const CHAMONIX = { lat: 45.9237, lon: 6.8694 };
const ZERMATT = { lat: 46.0207, lon: 7.7491 };

function run(items, names = {}) {
  const g = groupItems(items, S);
  const tripNames = new Map(g.trips.map((t, i) => [t.key, names[i] ?? null]));
  const paths = buildPaths(items, g, tripNames);
  return { g, paths: Object.fromEntries([...paths].map(([k, v]) => [k, v.join('/')])) };
}

test('zona de casa: las dos zonas configuradas', () => {
  assert.ok(isHome(HOME_A_PT, S));
  assert.ok(isHome(HOME_B_PT, S));
  assert.ok(!isHome(LONDON, S));
});

test('una semana en Londres es un solo viaje, con fotos y vídeos separados', () => {
  const items = [
    { id: 'a', kind: 'photo', date: d('2026-03-10T10:00'), ...LONDON },
    { id: 'b', kind: 'video', date: d('2026-03-12T10:00'), ...LONDON },
    { id: 'c', kind: 'photo', date: d('2026-03-16T10:00'), ...LONDON },
  ];
  const { g, paths } = run(items, ['Londres']);
  assert.equal(g.trips.length, 1);
  assert.equal(paths.a, 'FOTOS 2026/Londres_Marzo_26/FOTOS');
  assert.equal(paths.b, 'FOTOS 2026/Londres_Marzo_26/VIDEOS');
});

test('casa va a SIN CLASIFICAR y corta los viajes', () => {
  const items = [
    { id: 'a', kind: 'photo', date: d('2026-03-10T10:00'), ...LONDON },
    { id: 'h', kind: 'video', date: d('2026-03-11T10:00'), ...HOME_A_PT },
    { id: 'b', kind: 'photo', date: d('2026-03-12T10:00'), ...LONDON },
  ];
  const { g, paths } = run(items, ['Londres', 'Londres']);
  assert.equal(paths.h, 'FOTOS 2026/SIN CLASIFICAR/VIDEOS');
  assert.equal(g.trips.length, 2);
  assert.equal(paths.b, 'FOTOS 2026/Londres_Marzo_26 (2)/FOTOS');
});

test('un hueco de más de 2 días abre un viaje nuevo', () => {
  const items = [
    { id: 'a', kind: 'photo', date: d('2026-07-01T10:00'), ...CHAMONIX },
    { id: 'b', kind: 'photo', date: d('2026-07-02T10:00'), ...ZERMATT },
    { id: 'c', kind: 'photo', date: d('2026-07-20T10:00'), ...ZERMATT },
  ];
  const { g } = run(items);
  assert.equal(g.trips.length, 2);
  assert.equal(g.trips[0].items.length, 2);
});

test('sin GPS: se asigna por cercanía en el tiempo, o SinLugar', () => {
  const items = [
    { id: 'a', kind: 'photo', date: d('2026-03-10T10:00'), ...LONDON },
    { id: 'n1', kind: 'photo', date: d('2026-03-10T12:00') },
    { id: 'h', kind: 'photo', date: d('2026-05-01T10:00'), ...HOME_A_PT },
    { id: 'n2', kind: 'photo', date: d('2026-05-01T11:00') },
    { id: 'n3', kind: 'video', date: d('2026-08-15T11:00') },
  ];
  const { paths } = run(items, ['Londres']);
  assert.equal(paths.n1, 'FOTOS 2026/Londres_Marzo_26/FOTOS');
  assert.equal(paths.n2, 'FOTOS 2026/SIN CLASIFICAR/FOTOS');
  assert.equal(paths.n3, 'FOTOS 2026/SinLugar_Agosto_26/VIDEOS');
});

test('para borrar va a FOTOS AAAA/FOTOS PARA BORRAR según su propio año', () => {
  const items = [{ id: 's', kind: 'photo', date: d('2024-02-01T10:00'), toDelete: true, ...LONDON }];
  const { paths } = run(items);
  assert.equal(paths.s, 'FOTOS 2024/FOTOS PARA BORRAR');
});

test('nombre del viaje: ciudad, si no región, si no país', () => {
  const london = { city: 'Londres', county: 'Gran Londres', state: 'Inglaterra', country: 'Reino Unido' };
  assert.equal(chooseTripName([london, london, london]), 'Londres');
  const alps = [
    { city: 'Chamonix', county: 'Alta Saboya', state: 'Auvernia-Ródano-Alpes', country: 'Francia' },
    { city: 'Annecy', county: 'Alta Saboya', state: 'Auvernia-Ródano-Alpes', country: 'Francia' },
    { city: 'Megève', county: 'Alta Saboya', state: 'Auvernia-Ródano-Alpes', country: 'Francia' },
  ];
  assert.equal(chooseTripName(alps), 'Alta Saboya');
  const mixed = [
    { city: 'Chamonix', county: 'Alta Saboya', state: 'Auvernia-Ródano-Alpes', country: 'Francia' },
    { city: 'Zermatt', county: 'Visp', state: 'Valais', country: 'Suiza' },
  ];
  assert.equal(chooseTripName(mixed), 'Francia-Suiza');
});

test('fechas clave: "Cumple Nombre AAAA" con prioridad sobre casa y viajes', () => {
  const KS = { ...S, keyDates: [{ type: 'Cumple', name: 'Lucía', day: 14, month: 5 }] };
  const items = [
    { id: 'c1', kind: 'photo', date: d('2026-05-14T18:00'), ...HOME_A_PT },
    { id: 'c2', kind: 'video', date: d('2026-05-14T19:00') },
    { id: 'c3', kind: 'photo', date: d('2025-05-14T12:00'), ...LONDON },
    { id: 'x', kind: 'photo', date: d('2026-05-15T12:00'), ...HOME_A_PT },
    { id: 'b', kind: 'photo', date: d('2026-05-14T12:00'), toDelete: true },
  ];
  const g = groupItems(items, KS);
  const paths = Object.fromEntries([...buildPaths(items, g, new Map())].map(([k, v]) => [k, v.join('/')]));
  assert.equal(paths.c1, 'FOTOS 2026/Cumple Lucía 2026/FOTOS');
  assert.equal(paths.c2, 'FOTOS 2026/Cumple Lucía 2026/VIDEOS');
  assert.equal(paths.c3, 'FOTOS 2025/Cumple Lucía 2025/FOTOS');
  assert.equal(paths.x, 'FOTOS 2026/SIN CLASIFICAR/FOTOS');
  assert.equal(paths.b, 'FOTOS 2026/FOTOS PARA BORRAR');
});

test('fechas clave: margen de días y cambio de año', () => {
  const k = [{ type: 'Aniversario', name: 'boda', day: 31, month: 12 }];
  assert.equal(matchKeyDate(d('2027-01-01T10:00'), k, 0), null);
  assert.deepEqual(matchKeyDate(d('2027-01-01T10:00'), k, 1), { label: 'Aniversario boda 2026', year: 2026 });
  assert.equal(matchKeyDate(d('2026-12-29T10:00'), k, 1), null);
});
