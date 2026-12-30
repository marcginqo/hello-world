import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as M from '../web/model.js';
import { find, sameAddress } from '../web/search.js';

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

const RULES = M.DEFAULTS.applications;
const lots = (rows) => M.parseParcels(rows.map(([code, area, homes]) => ['x', '', code, area, homes, 0, -1, 0, 0, 0]));
const app = (o) => ({ rez: 'T', homes: 100, stage: 4, year: 2026, partial: false, lots: [0], ...o });
const sum = (a) => a.reduce((x, y) => x + y, 0);

test('without applications, growth fills plan capacity in equal yearly steps', () => {
  const plan = M.growthPlan(lots([['H2', 1000, 0], ['', 1000, 0], ['S4', 1000, 5000]]), [], { percent: 10, by: 2050, small: 100, low: 100, tower: 100 }, RULES, 2026);
  const end = M.addedBy(plan, 2050), half = M.addedBy(plan, 2038);
  assert.ok(Math.abs(end[0] - M.POPULATION * 0.1) < 1e-6);
  assert.equal(end[1] + end[2], 0);
  assert.ok(Math.abs(half[0] / end[0] - 0.5) < 1e-9);
});

test('applications never change the city total, only where and when it lands', () => {
  const growth = { ...M.DEFAULTS.growth }, p = lots([['H2', 5000, 0], ['L1', 90000, 0]]);
  const plan = M.growthPlan(p, [app({ homes: 5000 })], growth, RULES, 2026);
  for (const y of [2027, 2031, 2040, 2050]) {
    assert.ok(Math.abs(sum(M.addedBy(plan, y)) - (M.POPULATION * 0.56 * (y - 2026)) / 24) < 1e-3, y);
  }
  assert.equal(M.addedBy(plan, 2029)[0], 0, 'nothing before the ready year');
  assert.ok(Math.abs(M.addedBy(plan, 2030)[0] - 500 * RULES.people) < 1e-6, 'capped per site per year');
  assert.ok(Math.abs(M.addedBy(plan, 2050)[0] - 5000 * RULES.people) < 1e-6);
});

test('growth reached early stops at its end year', () => {
  const plan = M.growthPlan(lots([['H2', 1000, 0]]), [], { ...M.DEFAULTS.growth, by: 2040 }, RULES, 2026);
  assert.ok(Math.abs(M.addedBy(plan, 2040)[0] - M.POPULATION * 0.56) < 1e-3);
  assert.equal(M.addedBy(plan, 2050)[0], M.addedBy(plan, 2040)[0]);
});

test('earlier stages wait longer, and stalled applications are left out', () => {
  assert.equal(M.readyYear(app({ year: 2025 }), 4, 2026), 2029);
  assert.equal(M.readyYear(app({ stage: 3, year: 2026 }), 4, 2026), 2031);
  assert.equal(M.readyYear(app({ stage: 2, year: 2022 }), 4, 2026), 2031);
  assert.ok(M.isDormant(app({ stage: 2, year: 2017 }), 2026));
  assert.ok(!M.isDormant(app({ stage: 4, year: 2017 }), 2026));
});

test('people already on a redeveloped site are subtracted', () => {
  const p = lots([['H2', 1000, 1000], ['', 1, M.POPULATION * 50 - 1000]]); // 50 m2 each: 20 people on lot 0
  const plan = (partial) => M.growthPlan(p, [app({ partial })], M.DEFAULTS.growth, RULES, 2026).queue[0];
  assert.ok(Math.abs(sum(plan(false).arrivals.map((x) => x[1])) - (100 * RULES.people - 20)) < 1e-6);
  assert.ok(Math.abs(sum(plan(true).arrivals.map((x) => x[1])) - 100 * RULES.people) < 1e-6);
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

test('needed year is the first year the trigger is reached', () => {
  const steady = (total) => (y) => (total * (y - 2026)) / 24;
  assert.equal(M.neededYear(steady(60), 30, 2026), 2038);
  assert.equal(M.neededYear(steady(30), 30, 2026), 2050);
  assert.equal(M.neededYear(steady(29), 30, 2026), null);
  assert.equal(M.neededYear(() => 0, 0, 2026), null);
  assert.equal(M.neededYear((y) => (y >= 2031 ? 80 : 1), 30, 2026), 2031, 'a tower arriving at once');
});

test('cost applies the shared-dig saving to the water share only', () => {
  const m = { length: 100, diameter: 200, near: { 15: 0.5 } };
  const c = M.segmentCost(m, 15, M.DEFAULTS.costs);
  assert.equal(c.separate, 100 * 1800 + 50 * 1500);
  assert.equal(c.separate - c.together, 50 * 1500 * 0.2);
});

test('CSV quotes commas and quotes', () => {
  const csv = M.toCsv([{ applications: ['25-01', '25-02'], needed: 2030, id: 'X', street: 'A, "B"', area: '', mains: [1], length: 1, waterLength: 1, oldest: 1960, score: 1, density: 1, cost: 1, saving: 0 }]);
  assert.match(csv, /"A, ""B"""/);
});

test('real data: every trace ends, and results are sane', () => {
  const mains = M.parseMains(load('mains')), parcels = M.parseParcels(load('parcels')), apps = M.parseApplications(load('applications'));
  assert.ok(apps.every((a) => a.year > 2010 && a.lots.length && a.lots.every((i) => parcels[i])));
  assert.equal(load('lots').length, parcels.length);
  assert.equal(M.flowOrder(mains).length, mains.length, 'network must contain no loops');
  assert.ok(mains.every((m) => m.down >= -1 && m.down < mains.length && m.down !== m.index));
  assert.ok(parcels.every((p) => p.main < mains.length));
  const t0 = performance.now();
  const data = M.prepare(mains, parcels, apps);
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
  const data = M.prepare(M.parseMains(load('mains')), M.parseParcels(load('parcels')), M.parseApplications(load('applications')));
  const run = (growth, applications = {}) => M.evaluate(data, settings({ growth, applications }), 2026).projects.sort(M.SORTS.benefit);
  const plan = run({}), early = run({ by: 2040 }), half = run({ percent: 28 }), without = run({}, { use: 0 }), none = run({ percent: 0 });
  const km = (ps) => ps.reduce((a, p) => a + p.length, 0) / 1000;
  const show = (ps) => [ps.length, km(ps).toFixed(1), ps.filter((p) => p.needed <= 2035).length, ps.slice(0, 6).map((p) => `${p.street} ${p.needed}`).join(', ')].join(' | ');
  console.log(['plan', plan, 'early', early, 'half', half, 'without applications', without].map((x) => (typeof x === 'string' ? x : show(x))).join('\n'));
  assert.ok(plan.every((p) => p.needed >= 2026 && p.needed <= 2050));
  assert.ok(km(half) < km(plan));
  const shift = early.map((p) => [p, plan.find((q) => q.id === p.id)]).filter(([, q]) => q).map(([p, q]) => p.needed - q.needed);
  assert.ok(shift.every((d) => d <= 0) && shift.filter((d) => d < 0).length > shift.length / 2, 'faster growth never delays a project');
  assert.equal(none.length, 0);
  assert.notDeepEqual(without.map((p) => [p.id, p.needed]), plan.map((p) => [p.id, p.needed]));
  assert.notDeepEqual(half.slice(0, 10).map((p) => p.id), plan.slice(0, 10).map((p) => p.id));
});

const streets = load('addresses'), lotRows = load('parcels');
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
