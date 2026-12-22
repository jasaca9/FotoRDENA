import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listFolders, placeOf, suggestMerges, mergeFolders, renameFolder, snapshotFolders, restoreFolders } from '../js/folders.js';

const item = (id, group, date, o = {}) => ({
  id, kind: 'photo', type: 'trip', date: new Date(date),
  segments: [`FOTOS ${date.slice(0, 4)}`, group, o.kind === 'video' ? 'VIDEOS' : 'FOTOS'], ...o,
});
const sample = () => [
  item('a', 'Londres_Marzo_26', '2026-03-10'),
  item('b', 'Londres_Mayo_26', '2026-05-02', { kind: 'video' }),
  item('c', 'Alta Saboya_Julio_26', '2026-07-03'),
  item('d', 'Londres_Marzo_25', '2025-03-10'),
  item('e', 'Londres_Marzo_26', '2026-03-10', { dupOf: 'x' }),
];

test('lista de carpetas: cuenta, ordena por fecha e ignora duplicados', () => {
  const f = listFolders(sample());
  assert.deepEqual(f.map((x) => x.key), ['FOTOS 2025/Londres_Marzo_25', 'FOTOS 2026/Londres_Marzo_26', 'FOTOS 2026/Londres_Mayo_26', 'FOTOS 2026/Alta Saboya_Julio_26']);
  assert.equal(f[1].photos, 1);
});

test('lugar de una carpeta', () => {
  assert.equal(placeOf('Londres_Marzo_26 (2)'), 'Londres');
  assert.equal(placeOf('Alta Saboya_Julio_26'), 'Alta Saboya');
  assert.equal(placeOf('Mi viaje'), null);
});

test('sugiere juntar el mismo lugar dentro del mismo año', () => {
  const s = suggestMerges(listFolders(sample()));
  assert.equal(s.length, 1);
  assert.deepEqual(s[0].folders.map((f) => f.group), ['Londres_Marzo_26', 'Londres_Mayo_26']);
});

test('juntar conserva fotos y vídeos separados, y se puede deshacer', () => {
  const items = sample();
  const snap = snapshotFolders(items);
  const [, target, src] = listFolders(items);
  mergeFolders([src, target], target);
  const f = listFolders(items);
  assert.equal(f.length, 3);
  assert.deepEqual([f[1].photos, f[1].videos], [1, 1]);
  assert.deepEqual(items[1].segments, ['FOTOS 2026', 'Londres_Marzo_26', 'VIDEOS']);
  restoreFolders(snap);
  assert.equal(listFolders(items).length, 4);
});

test('renombrar: limpia el nombre y detecta conflictos en el mismo año', () => {
  const items = sample();
  let f = listFolders(items);
  assert.equal(renameFolder(f, f[3], '  ').status, 'empty');
  assert.equal(renameFolder(f, f[3], 'Alpes: Julio?').name, 'Alpes Julio');
  f = listFolders(items);
  const r = renameFolder(f, f[2], 'londres_marzo_26');
  assert.equal(r.status, 'conflict');
  assert.equal(r.existing.group, 'Londres_Marzo_26');
});
