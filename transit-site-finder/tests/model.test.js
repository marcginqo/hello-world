import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as M from '../web/model.js';

const load = (n) => JSON.parse(fs.readFileSync(new URL(`../web/data/${n}.json`, import.meta.url)));
// A made-up block: rectangles in metres turned into lots
const block = (boxes, storeys = 40) => boxes.map(([x, y, w, h], id) => ({
  id, address: `${id * 2 + 100} Test St`, storeys, shops: 0, zone: 'R1', station: 0, metres: 100, area: w * h, strata: 0, rental: 0, homes: 1, worth: 10, tall: 5, floor: 100, stream: 0, status: '', application: '',
  rings: [[[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]].map(M.toLngLat)],
  near: boxes.flatMap(([a, b, c, d], j) => (j !== id && b === y && (a === x + w || a + c === x) ? [[j, h]] : [])),
}));
const xy = (site) => site.blocks.map((b) => b.map(M.toXY));
const span = (b, k) => [Math.min(...b.map((p) => p[k])), Math.max(...b.map((p) => p[k]))];

test('a tower needs room: one house lot is too tight, a wide site is not', () => {
  const w = M.prepare(block([[0, 0, 15, 40], [15, 0, 15, 40], [30, 0, 60, 60]]));
  assert.equal(M.shape(w, [0]).kind, 'low');
  assert.equal(M.shape(w, [2]).top, 40);
});
test('towers keep 12.5 m from a next-door lot and 3 m from the street', () => {
  const w = M.prepare(block([[-20, 0, 20, 60], [0, 0, 60, 60]]));
  const [b] = xy(M.shape(w, [1]));
  assert.ok(span(b, 0)[0] >= 12.5 - 1);
  for (const [lo, hi] of [span(b, 0), span(b, 1)]) assert.ok(lo >= 2 && hi <= 58);
});
test('two towers stand at least 25 m apart and stay under 900 m2', () => {
  const s = M.shape(M.prepare(block([[0, 0, 110, 50]])), [0]);
  assert.equal(s.blocks.length, 2);
  const [a, b] = xy(s).map((p) => span(p, 0)).sort((p, q) => p[0] - q[0]);
  assert.ok(b[0] - a[1] >= 24.9);
  for (const p of xy(s)) assert.ok((span(p, 0)[1] - span(p, 0)[0]) * (span(p, 1)[1] - span(p, 1)[0]) <= 901);
});
test('a turned site gives the same buildings', () => {
  const lots = block([[0, 0, 70, 60]]), a = 0.5;
  const turned = structuredClone(lots);
  turned[0].rings = lots[0].rings.map((r) => r.map(M.toXY).map(([x, y]) => M.toLngLat([x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)])));
  const [p, q] = [lots, turned].map((l) => M.shape(M.prepare(l), [0]));
  assert.equal(p.blocks.length, q.blocks.length);
  assert.ok(Math.abs(p.yard - q.yard) / p.yard < 0.04);
});
test('joining lots never lowers what fits', () => {
  const w = M.prepare(block([[0, 0, 15, 45], [15, 0, 15, 45], [30, 0, 15, 45], [45, 0, 15, 45]], 12));
  const tops = [[0], [0, 1], [0, 1, 2], [0, 1, 2, 3]].map((i) => M.shape(w, i).top);
  assert.deepEqual([...tops].sort((a, b) => a - b), tops);
  assert.equal(tops.at(-1), 12);
});
test('home count follows floor area, home size and shops', () => {
  const lots = block([[0, 0, 60, 60]]), w = M.prepare(lots), s = M.shape(w, [0]);
  const a = M.count(w, [0], s, { home: 60, cover: 50, large: 0 }), b = M.count(w, [0], s, { home: 90, cover: 50, large: 0 });
  assert.equal(a.floor, 1800 * 4 + s.upper * 36);
  assert.equal(a.homes, Math.round((a.floor * 0.85) / 60));
  assert.ok(b.homes < a.homes && a.added === a.homes - 1);
  lots[0].shops = 1;
  assert.ok(M.count(w, [0], s).homes < M.count(M.prepare(block([[0, 0, 60, 60]])), [0], s).homes);
});
test('large sites give up land for streets and parks', () => {
  const w = M.prepare(block([[0, 0, 150, 100]])), s = M.shape(w, [0]);
  assert.ok(Math.abs(M.count(w, [0], s, { home: 65, cover: 50, large: 25 }).floor / M.count(w, [0], s, { home: 65, cover: 50, large: 0 }).floor - 0.75) < 1e-9);
});
test('a rail line is noticed only when it is close', () => {
  const w = M.prepare(block([[0, 0, 30, 30]])), line = (x) => [[[x, -50], [x, 90]].map(M.toLngLat)];
  assert.ok(M.nearLine(w, [0], line(15), 8) && M.nearLine(w, [0], line(36), 8));
  assert.ok(!M.nearLine(w, [0], line(45), 8));
});
test('names and filters', () => {
  const w = M.prepare(block([[0, 0, 15, 40], [15, 0, 15, 40]]));
  assert.equal(M.siteName(w, [0, 1]), '100 to 102 Test St');
  assert.ok(M.connected(w, [0, 1]));
});

const world = M.prepare(M.parseLots(load('lots')), load('others')), sites = M.parseSites(load('sites'));
const counted = sites.map((s) => ({ ...s, ...M.count(world, s.lots, s.shape), about: M.describe(world, s.lots) }));
const all = { station: -1, storeys: 8, lots: 14, rental: true, large: true, sort: 'added' };
test('suggested sites are whole, separate and hold their planned height', () => {
  const used = sites.flatMap((s) => s.lots);
  assert.equal(new Set(used).size, used.length);
  for (const s of counted) {
    assert.ok(s.reaches && s.lots.length <= 14 && s.rings.length && M.connected(world, s.lots));
    assert.equal(new Set(s.lots.map((i) => world.lots[i].storeys)).size, 1);
    assert.ok(s.lots.every((i) => M.OPEN(world.lots[i])));
  }
});
test('stored shapes match a fresh calculation', () => {
  for (const s of sites.filter((_, i) => i % 40 === 0)) {
    const f = M.shape(world, s.lots);
    assert.equal(f.blocks.length, s.shape.buildings);
    assert.equal(Math.round(f.upper), s.shape.upper);
  }
});
test('filters only narrow the list, and sorting holds', () => {
  const n = M.choose(counted, all).length;
  for (const f of [{ storeys: 20 }, { lots: 2 }, { rental: false }, { large: false }, { station: 1 }]) assert.ok(M.choose(counted, { ...all, ...f }).length < n);
  const list = M.choose(counted, all).map((s) => s.added);
  assert.ok(list.every((v, i) => !i || v <= list[i - 1]));
});
test('lot records are sound', () => {
  for (const l of world.lots) assert.ok(M.CLASSES.includes(l.storeys) && l.metres <= 800 && l.area > 0 && l.near.every(([j]) => world.lots[j].near.some(([k]) => k === l.id)));
});
test('csv text cannot run as a formula', () => assert.equal(M.toCsv([['=1+1', -2, 'a,"b"']]), `'=1+1,-2,"a,""b"""\r\n`));
