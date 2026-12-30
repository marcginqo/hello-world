import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as M from '../web/model.js';
import { find, sameAddress } from '../web/search.js';

const load = (n) => JSON.parse(fs.readFileSync(new URL(`../web/data/${n}.json`, import.meta.url)));
const data = { hollows: M.parseHollows(load('hollows')), buildings: M.parseBuildings(load('buildings')), pipes: M.parsePipes(load('pipes')), lots: M.parseLots(load('lots')) };
const run = (source, change = {}) => { const s = structuredClone(M.DEFAULTS); s.source = source; Object.assign(s[source], change); return M.evaluate(data, s); };
const wet = (r) => r.depths.filter((d) => d >= M.TOUCH).length;
const rising = (list) => list.every((v, i) => !i || v >= list[i - 1]);
const hollow = (o) => ({ id: 0, volumes: [0, 50, 100], depth: 1, catchment: 1000, runoff: 0.5, rate: 0, down: -1, ...o });
const storm = { years: 10, climate: 'now', drains: 100 };

test('rain grows with storm size, duration and climate', () => {
  for (const climate of Object.keys(M.CLIMATE)) for (let i = 0; i < 9; i++) assert.ok(rising(M.RETURNS.map((years) => M.rainfall({ years, climate })[i])));
  assert.ok(rising(M.rainfall(storm)));
  assert.ok(M.rainfall({ ...storm, climate: '2085' })[8] > M.rainfall({ ...storm, climate: '2055' })[8]);
});
test('intensity matches the table and falls as storms get longer', () => {
  const rain = M.rainfall(storm);
  assert.ok(Math.abs(M.intensity(rain, 60) - rain[4]) < 1e-9);
  assert.ok(Math.abs(M.intensity(rain, 10) - rain[1] * 6) < 1e-9);
  assert.ok(M.intensity(rain, 8) > M.intensity(rain, 12));
  assert.equal(M.intensity(rain, 1), M.intensity(rain, 5));
});
test('surplus is rain minus what drains take, at the worst duration', () => {
  const rain = M.rainfall(storm);
  assert.deepEqual(M.surplus(rain, 1, 0), { mm: rain[8], minutes: 1440 });
  assert.equal(M.surplus(rain, 0.5, 500).mm, 0);
  assert.ok(M.surplus(rain, 1, 20).minutes < 1440);
});
test('water level follows the volume curve', () => {
  assert.equal(M.levelFor([0, 10, 100], 2, 0), 0);
  assert.equal(M.levelFor([0, 10, 100], 2, 10), 1);
  assert.equal(M.levelFor([0, 10, 100], 2, 55), 1.5);
  assert.equal(M.levelFor([0, 10, 100], 2, 999), 2);
});
test('a full hollow spills into the next one', () => {
  const small = hollow({ volumes: [0, 1, 2], down: 1 });
  const big = hollow({ id: 1, volumes: [0, 500, 1000], catchment: 0 });
  const mm = M.rainfall(storm)[8];
  const [a, b] = M.fillHollows([small, big], storm);
  assert.equal(a, 1);
  assert.ok(Math.abs(b - (mm / 1000 * 0.5 * 1000 - 2) / 1000) < 1e-9);
});
test('hollows that drain in a ring still settle', () => {
  const w = M.fillHollows([hollow({ down: 1 }), hollow({ id: 1, down: 0 })], storm);
  assert.ok(w.every(Number.isFinite));
});
test('pipe load is the rational method over capacity', () => {
  const [v] = M.pipeLoad([{ ca: 3.6, minutes: 60, capacity: 0.1 }], storm);
  assert.ok(Math.abs(v - (3.6 * M.rainfall(storm)[4]) / 360 / 0.1) < 1e-9);
});
test('more rain or worse drains never makes a building drier', () => {
  assert.ok(rising(M.RETURNS.map((years) => wet(run('rain', { years })))));
  const a = run('rain', { drains: 100 }).depths, b = run('rain', { drains: 20 }).depths;
  assert.ok(a.every((v, i) => b[i] >= v - 1e-9));
});
test('higher creeks and river reach more, and dikes never add water', () => {
  assert.ok(rising(M.RISES.map((rise) => wet(run('creek', { rise })))));
  assert.ok(rising(M.LEVELS.map((level) => wet(run('river', { level })))));
  for (const level of M.LEVELS) assert.ok(wet(run('river', { level, dikes: 1 })) <= wet(run('river', { level })));
});
test('places hold every wet building once', () => {
  for (const s of ['rain', 'creek', 'river']) {
    const r = run(s), all = r.places.flatMap((p) => p.buildings);
    assert.equal(all.length, wet(r));
    assert.equal(new Set(all).size, all.length);
    assert.ok(r.places.every((p) => p.name));
  }
});
test('data files point at records that exist', () => {
  for (const h of data.hollows) assert.ok(h.down < data.hollows.length && rising(h.volumes) && h.rings.length && h.catchment >= h.area * 0.99);
  for (const b of data.buildings) assert.ok(b.hollow < data.hollows.length && b.ring.length > 3 && (b.hollow < 0 || b.sill > -0.02));
  for (const l of data.lots) assert.ok(l.pipe < data.pipes.length && l.buildings.every((i) => data.buildings[i]));
  for (const p of data.pipes) assert.ok(p.capacity > 0 && p.ca > 0 && p.minutes >= 5);
});
test('csv text cannot run as a formula', () => assert.equal(M.toCsv([['=1+1', -2, 'a,"b"']]), `'=1+1,-2,"a,""b"""\r\n`));

const streets = load('addresses'), lotRows = load('lots');
test('addresses are found however they are typed', () => {
  for (const q of ['6450 Telford Avenue', '6450 telford ave', '6450 Telford Aven', '6450 Telford Ave, Burnaby, BC V5H 2Z2', '#1201 6450 Telford Ave', '1201-6450 telford']) {
    const [hit] = find(streets, q).hits;
    assert.equal(hit?.label, '6450 Telford Avenue', q);
    assert.equal(lotRows[hit.lot][0], '6450 Telford Av');
  }
  assert.match(find(streets, 'zzz road').note, /No Burnaby address/);
  assert.match(find(streets, '4900 canada way').note, /No number 4900/);
});
test('every lot address in this app can be searched', () => {
  const by = new Map();
  for (const [name, rows] of streets) for (const [n, lot] of rows) { if (!by.has(n)) by.set(n, []); by.get(n).push([`${n} ${name}`, lot]); }
  const lost = [];
  let astray = 0;
  for (const [address] of lotRows) {
    if (!/^[1-9]\d* [A-Z0-9]/.test(address)) continue;
    const entry = (by.get(parseInt(address, 10)) || []).find(([label]) => sameAddress(label, address));
    if (!entry) lost.push(address);
    else if (entry[1] < 0 || lotRows[entry[1]][0] !== address) astray++;
  }
  assert.ok(lost.length <= 1, `${lost.length} lost: ${lost.slice(0, 40).join('; ')}`);
  assert.ok(astray === 0, `${astray} lead to another lot`);
});
