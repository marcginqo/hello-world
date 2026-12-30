import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as M from '../web/model.js';
import { money, PRICES, CHARGES, belowShare } from '../web/money.js';
import { find, parse } from '../web/search.js';
import * as C from '../web/city.js';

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
for (const s of counted) s.money = money(s, s.about);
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
test('money adds up, and the break-even price really breaks even', () => {
  for (const s of counted.filter((x, i) => i % 25 === 0 && x.about.value != null)) {
    const m = s.money;
    assert.ok(Math.abs(m.sales - m.build - m.soft - m.charges - m.profit - m.land - m.left) < 1);
    assert.ok(Math.abs(money(s, s.about, { ...PRICES, price: m.even }).left) < 1);
    assert.equal(m.charges, s.homes * CHARGES);
    assert.ok(money(s, s.about, { ...PRICES, price: 1300 }).left > m.left);
    for (const k of ['build', 'stalls', 'soft', 'profit', 'extra']) assert.ok(money(s, s.about, { ...PRICES, [k]: PRICES[k] * 1.2 }).even > m.even, k);
  }
});
test('a worked example matches sums done by hand', () => {
  const r = { floor: 1100, shops: 100, storeys: 12, top: 12, homes: 13 }, m = money(r, { station: 1, value: 1e6 });
  const sqft = 10763.9;
  assert.ok(Math.abs(m.sales - sqft * 0.85 * (0.9 + 0.1 * 0.4) * 1150) < 1);
  assert.ok(Math.abs(m.build - (sqft * 365 + 13 * 0.5 * 375 * 247.5)) < 1);
  assert.equal(m.charges, 13 * 59685);
  assert.equal(m.land, 1.2e6);
});
test('below-market homes follow the bylaw table', () => assert.deepEqual([belowShare(8, 1), belowShare(12, 1), belowShare(40, 9)], [0, 0.1, 0.05]));
test('a site with no assessed value gets no break-even price and sorts last', () => {
  const list = M.choose(counted, { ...all, sort: 'even' }).map((s) => s.money.even);
  assert.ok(list.every((v, i) => !i || (v ?? Infinity) >= (list[i - 1] ?? Infinity)));
  assert.equal(money(counted[0], { ...counted[0].about, value: null }).left, null);
});
const streets = load('addresses'), first = (q) => find(streets, q).hits[0]?.label;
test('addresses are found however they are typed', () => {
  for (const q of ['6450 Telford Avenue', '6450 telford ave', '6450 TELFORD AV.', '6450 Telford Aven', '6450 telford', '6450 Telford Ave, Burnaby, BC V5H 2Z2', '#1201 6450 Telford Ave', '1201-6450 Telford', 'unit 5 6450 telford']) assert.equal(first(q), '6450 Telford Avenue', q);
  assert.equal(first('4567 lougheed hwy'), '4567 Lougheed Highway');
  assert.equal(first('4949 canada way burnaby'), '4949 Canada Way');
  assert.equal(first('7201 11th'), '7201 11th Avenue');
  assert.match(first('telford'), /Telford/);
});
test('search explains itself when nothing matches exactly', () => {
  assert.match(find(streets, '4900 canada way').note, /No number 4900/);
  assert.match(find(streets, 'wilingdon').note, /Similar/);
  assert.match(find(streets, 'zzz road').note, /No Burnaby address/);
  assert.deepEqual(find(streets, ''), { hits: [], note: '' });
  assert.deepEqual(parse('10th ave'), { number: null, street: ['10th', 'ave'] });
});
test('every lot address can be searched and leads to its own lot', () => {
  for (const [, rows] of streets) for (const [n, lot, x, y] of rows) assert.ok(n > 0 && lot < world.lots.length && Math.abs(x + 122.98) < 0.2 && Math.abs(y - 49.24) < 0.1);
  const long = { Av: 'Avenue', St: 'Street', Hy: 'Highway' };
  for (const l of world.lots.filter((x, i) => i % 60 === 0 && /^\d+ .* (Av|St|Hy)$/.test(x.address))) {
    const hit = find(streets, l.address).hits[0];
    assert.equal(hit.label, l.address.replace(/(Av|St|Hy)$/, (t) => long[t]));
    assert.equal(world.lots[hit.lot].address, l.address);
  }
});
test('rule tests: stored results match the rules and today matches the site list', () => {
  const data = load('rules'), base = C.result(world, data, C.TODAY), t = C.totals(world, base);
  assert.equal(Object.keys(data.runs).length, 48);
  assert.equal(t.alone + t.joined + t.stuck, t.open);
  assert.equal(t.open, world.lots.filter(M.OPEN).length);
  assert.deepEqual(new Set(base.groups.flatMap((g) => g.lots)), new Set(sites.flatMap((s) => s.lots)));
  for (const r of [{ tall: 15, mid: 18, yard: 2, slim: 0 }, { tall: 30, mid: 9, yard: 4, slim: 1 }]) {
    const res = C.result(world, data, r);
    for (const g of res.groups.filter((_, i) => i % 90 === 0)) { const s = M.shape(world, g.lots, undefined, M.withRules(r)); assert.equal(s.top, s.storeys); assert.equal(M.count(world, g.lots, s).homes, g.homes); }
  }
  // More room between buildings never helps a lot stand alone
  const alone = (r) => C.totals(world, C.result(world, data, { ...C.TODAY, ...r })).alone;
  for (const [k, list] of Object.entries(data.options)) if (k !== 'slim') for (let i = 1; i < list.length; i++) assert.ok(alone({ [k]: list[i] }) <= alone({ [k]: list[i - 1] }), k);
  assert.ok(alone({ slim: 1 }) >= alone({}));
});
test('finished buildings are told apart from approved projects', () => {
  const at = (q) => world.lots[find(streets, q).hits[0].lot];
  for (const q of ['5685 Halley Avenue', '5987 Wilson Avenue', '6073 Wilson Avenue']) assert.equal(at(q).status, 'finished', q);
  assert.equal(at('5980 Kathleen Avenue').status, 'likely'); // rental tower
  for (const q of ['6035 Wilson Avenue', '5860 Olive Avenue', '4621 Dawson Street']) assert.equal(at(q).status, 'approved', q); // pits and cranes in the 2026 photo
  for (const l of world.lots.filter(M.DONE)) assert.ok(!M.OPEN(l) && (l.status === 'likely' || l.strata > 2));
});
test('csv text cannot run as a formula', () => assert.equal(M.toCsv([['=1+1', -2, 'a,"b"']]), `'=1+1,-2,"a,""b"""\r\n`));
