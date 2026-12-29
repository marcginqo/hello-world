import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as M from '../web/model.js';

const load = (n) => JSON.parse(readFileSync(new URL(`../web/data/${n}.json`, import.meta.url)));
const settings = (patch = {}) => { const s = structuredClone(M.DEFAULTS); for (const k in patch) Object.assign(s[k], patch[k]); return s; };
const E = 1 / (111320 * Math.cos((49.24 * Math.PI) / 180)); // degrees longitude per metre

// Three pipes in a row, A -> B -> C, 80 m each, with one parcel on A.
const row = (id, i, down, o = {}) => [id, o.kind || 'S', 0, o.mat || 'VCP', 200, o.year || 1960, 0.01, 80, down, 'Main St', 'Test', 1, 1, 1, [[-123 + i * 80 * E, 49.24], [-123 + (i + 1) * 80 * E, 49.24]]];
const tiny = (o = []) => M.prepare(
  M.parseMains([row('A', 0, 1, o[0]), row('B', 1, 2, o[1]), row('C', 2, -1, o[2])]),
  M.parseParcels([['1 Main St', 'Townhouse', 'TH', 1000, 200, 0, 0, 1, -123 + 40 * E, 49.2402]]));

test('trace follows flow and survives loops', () => {
  const { mains } = tiny();
  assert.deepEqual(M.trace(mains, 0), [0, 1, 2]);
  mains[2].down = 0;
  assert.deepEqual(M.trace(mains, 1), [1, 2, 0]);
});

test('pipe capacity matches the textbook full-pipe value', () => {
  // 200 mm at 1% with n = 0.013 carries about 33 L/s.
  assert.ok(Math.abs(M.pipeCapacity(200, 0.01) - 32.8) < 0.5);
});

test('growth totals the requested population and only lands where the plan allows', () => {
  const p = M.parseParcels([['a', '', 'H2', 1000, 0, 0, -1, 0, 0, 0], ['b', '', '', 1000, 0, 0, -1, 0, 0, 0], ['c', '', 'S4', 1000, 5000, 0, -1, 0, 0, 0]]);
  const g = M.allocateGrowth(p, { percent: 10, small: 100, low: 100, tower: 100 });
  assert.ok(Math.abs(g[0] - M.POPULATION * 0.1) < 1e-6);
  assert.equal(g[1] + g[2], 0);
});

test('flow accumulates downstream', () => {
  const d = tiny();
  const u = M.capacityUse(d, [500], M.DEFAULTS.flow);
  assert.ok(u[0].later > u[0].now);
  assert.equal(u[2].later, u[0].later);
});

test('mains below a combined sewer get no capacity figure and still get a score', () => {
  const r = M.evaluate(tiny([{ kind: 'C' }]), settings(), 2026);
  assert.equal(r.segments[2].use.later, null);
  assert.ok(r.segments[2].score > 0);
});

test('only parcels within the radius are matched', () => {
  assert.deepEqual(tiny().near, [[0], [0], []]);
});

test('adjoining priority mains form one project; a gap splits them', () => {
  const all = settings({});
  const d = tiny();
  d.near = [[0], [0], [0]];
  assert.deepEqual(M.evaluate(d, all, 2026).projects.map((p) => p.mains), [[0, 1, 2]]);
  const gap = tiny([{}, { year: 1990 }, {}]);
  gap.near = [[0], [0], [0]];
  assert.equal(M.evaluate(gap, all, 2026).projects.length, 2);
});

test('projects shorter than the minimum are dropped and unmarked', () => {
  const d = tiny();
  d.near = [[0], [0], [0]];
  const r = M.evaluate(d, settings({ cutoffs: { minLength: 300 } }), 2026);
  assert.equal(r.projects.length, 0);
  assert.ok(r.segments.every((s) => !s.priority));
});

test('growth timing: half the growth takes twice as long to reach the trigger', () => {
  assert.equal(M.neededYear(60, 30, 24, 2026), 2038);
  assert.equal(M.neededYear(30, 30, 24, 2026), 2050);
  assert.equal(M.neededYear(29, 30, 24, 2026), null);
  assert.equal(M.neededYear(0, 0, 24, 2026), null);
});

test('growth pace: early growth is complete by the horizon, late growth is partial', () => {
  assert.deepEqual(M.growthPace({ by: 2040 }, 2026), { years: 14, share: 1 });
  assert.deepEqual(M.growthPace({ by: 2074 }, 2026), { years: 24, share: 0.5 });
  assert.equal(M.arrived({ by: 2040 }, 2026, 2033), 0.5);
  assert.equal(M.arrived({ by: 2040 }, 2026, 2045), 1);
});

test('cost applies the shared-dig saving to the water share only', () => {
  const m = { length: 100, diameter: 200, near: { 15: 0.5 } };
  const c = M.segmentCost(m, 15, M.DEFAULTS.costs);
  assert.equal(c.separate, 100 * 1800 + 50 * 1500);
  assert.equal(c.separate - c.together, 50 * 1500 * 0.2);
});

test('CSV quotes commas and quotes', () => {
  const csv = M.toCsv([{ needed: 2030, id: 'X', street: 'A, "B"', area: '', mains: [1], length: 1, waterLength: 1, oldest: 1960, score: 1, density: 1, cost: 1, saving: 0 }]);
  assert.match(csv, /"A, ""B"""/);
});

test('real data: every trace ends, and results are sane', () => {
  const mains = M.parseMains(load('mains')), parcels = M.parseParcels(load('parcels'));
  assert.equal(load('lots').length, parcels.length);
  assert.equal(M.flowOrder(mains).length, mains.length, 'network must contain no loops');
  assert.ok(mains.every((m) => m.down >= -1 && m.down < mains.length && m.down !== m.index));
  assert.ok(parcels.every((p) => p.main < mains.length));
  const t0 = performance.now();
  const data = M.prepare(mains, parcels);
  const t1 = performance.now();
  const r = M.evaluate(data, M.DEFAULTS, 2026);
  const t2 = performance.now();
  assert.ok(r.segments.every((s) => s.score >= 0 && s.score <= 100));
  const km = r.projects.reduce((a, p) => a + p.length, 0) / 1000;
  assert.ok(km > 1 && km < 60, `priority length ${km}`);
  assert.ok(Math.abs(r.added.reduce((a, b) => a + b, 0) - M.POPULATION * 0.56) < 1);
  const over = (f, k) => mains.reduce((a, m, i) => a + (r.segments[i].use[f] > k ? m.length : 0), 0) / 1000;
  console.log({ prepareMs: t1 - t0, evaluateMs: t2 - t1, km, projects: r.projects.length, over70now: over('now', 0.7), over70later: over('later', 0.7), estimatedKm: mains.reduce((a, m, i) => a + (r.segments[i].use.now != null ? m.length : 0), 0) / 1000, totalKm: mains.reduce((a, m) => a + m.length, 0) / 1000, pre1970: mains.reduce((a, m) => a + (m.year < 1970 ? m.length : 0), 0) / 1000 });
  console.table([...r.projects].sort(M.SORTS.benefit).slice(0, 8).map((p) => ({ s: p.street, a: p.area, n: p.mains.length, len: p.length, score: p.score, cost: p.cost })));
});

test('real data: pace changes the years, the list and the ranking', () => {
  const data = M.prepare(M.parseMains(load('mains')), M.parseParcels(load('parcels')));
  const run = (growth) => M.evaluate(data, settings({ growth }), 2026).projects.sort(M.SORTS.benefit);
  const plan = run({}), early = run({ by: 2040 }), half = run({ percent: 28 }), none = run({ percent: 0 });
  const km = (ps) => ps.reduce((a, p) => a + p.length, 0) / 1000;
  const show = (ps) => [ps.length, km(ps).toFixed(1), ps.filter((p) => p.needed <= 2035).length, ps.slice(0, 6).map((p) => `${p.street} ${p.needed}`).join(', ')].join(' | ');
  console.log(['plan', plan, 'early', early, 'half', half].map((x) => (typeof x === 'string' ? x : show(x))).join('\n'));
  assert.ok(plan.every((p) => p.needed >= 2026 && p.needed <= 2050));
  assert.ok(km(half) < km(plan));
  assert.ok(early[0].needed < plan.find((p) => p.id === early[0].id).needed);
  assert.equal(none.length, 0);
  assert.notDeepEqual(half.slice(0, 10).map((p) => p.id), plan.slice(0, 10).map((p) => p.id));
});
