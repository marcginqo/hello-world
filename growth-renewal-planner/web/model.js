// The planner's calculations. No DOM and no map here, so it can be tested in Node.

export const HORIZON = 2050; // last year of the Burnaby 2050 plan and of the timeline
export const POPULATION = 249125; // City of Burnaby, 2021 Census

// Assumed floor area ratio for each 2050 plan designation.
export const FLOOR_RATIO = { S4: 0.7, S6: 0.85, TH: 1.2, L1: 1.5, L2: 2.0, L3: 2.4, M1: 3.2, M2: 4.2, H1: 5.5, H2: 7.5 };
const GROUP = { S4: 'small', S6: 'small', TH: 'low', L1: 'low', L2: 'low', L3: 'low', M1: 'tower', M2: 'tower', H1: 'tower', H2: 'tower' };

// Assumed relative concern by sewer material, 0 to 1. Not a measured failure rate.
const MATERIAL_CONCERN = { ACP: 1, CONC: 0.8, NCP: 0.8, STL: 0.8, VCP: 0.7, CI: 0.7, RCP: 0.6, DI: 0.4, PVC: 0.1, HDPE: 0.1, PEP: 0.1 };
export const MATERIAL_NAMES = { ACP: 'Asbestos cement', ACC: 'Asbestos cement', AC: 'Asbestos cement', CONC: 'Concrete', NCP: 'Non-reinforced concrete', STL: 'Steel', VCP: 'Vitrified clay', CI: 'Cast iron', CIC: 'Cast iron', RCP: 'Reinforced concrete', DI: 'Ductile iron', PVC: 'PVC', HDPE: 'HDPE', PEP: 'Polyethylene' };

export const HOUSING_NAMES = { S4: 'Multiplex, up to 4 homes', S6: 'Multiplex, up to 6 homes', TH: 'Townhouse', L1: 'Low-rise, 4 storeys', L2: 'Low-rise, 6 storeys', L3: 'Low-rise, 8 storeys', M1: 'Mid-rise, 12 storeys', M2: 'Mid-rise, 20 storeys', H1: 'Tower, 30 storeys', H2: 'Tower, 40+ storeys' };

export const DEFAULTS = {
  weights: { age: 30, material: 15, water: 20, growth: 25, capacity: 10 },
  cutoffs: { before: 1970, distance: 15, share: 50, trigger: 30, minLength: 50 },
  growth: { percent: 56, by: 2050, small: 100, low: 100, tower: 100 },
  flow: { litres: 300, inflow: 0.13, nonres: 3 },
  // Placeholder dollars per metre. Burnaby publishes no cost data.
  costs: { sewerSmall: 1800, sewerMedium: 2400, sewerLarge: 3600, water: 1500, saving: 20 },
};

const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const NEAR = 100; // metres: growth this close to a main counts toward it
const BUNDLE_GAP = 60; // metres between pipe ends that still count as one project
const LAT = 111320;
const LNG = LAT * Math.cos((49.24 * Math.PI) / 180);

export function parseMains(rows) {
  return rows.map(([id, kind, pumped, material, diameter, year, slope, length, down, street, area, n10, n15, n25, coords], index) => ({
    index, id, kind, pumped: !!pumped, material, diameter, year, slope, length, down, street, area,
    near: { 10: n10, 15: n15, 25: n25 }, coords,
  }));
}

export function parseParcels(rows) {
  return rows.map(([address, landUse, code, area, homes, nonres, main, byService, lng, lat], index) => ({
    index, address, landUse, code, area, homes, nonres, main, byService: !!byService, lng, lat,
  }));
}

export function materialConcern(code) {
  if (code in MATERIAL_CONCERN) return MATERIAL_CONCERN[code];
  // Codes such as VCPPVC are a pipe relined or part-replaced with PVC.
  return code.endsWith('PVC') ? 0.3 : 0.5;
}

// Upstream-to-downstream order, so flows can be summed in one pass.
export function flowOrder(mains) {
  const waiting = new Int32Array(mains.length);
  for (const m of mains) if (m.down >= 0) waiting[m.down]++;
  const queue = mains.filter((m) => !waiting[m.index]).map((m) => m.index);
  for (let i = 0; i < queue.length; i++) {
    const next = mains[queue[i]].down;
    if (next >= 0 && --waiting[next] === 0) queue.push(next);
  }
  return queue;
}

export function trace(mains, start) {
  const path = [];
  const seen = new Set();
  for (let i = start; i >= 0 && !seen.has(i); i = mains[i].down) {
    seen.add(i);
    path.push(i);
  }
  return path;
}

function segmentDistance(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

// For each main, the parcels whose centre is within `radius` metres.
export function parcelsNear(mains, parcels, radius = NEAR) {
  const cells = new Map();
  const xs = parcels.map((p) => p.lng * LNG), ys = parcels.map((p) => p.lat * LAT);
  const key = (cx, cy) => cx * 1e6 + cy;
  parcels.forEach((_, i) => {
    const k = key(Math.floor(xs[i] / radius), Math.floor(ys[i] / radius));
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(i);
  });
  return mains.map((m) => {
    const line = m.coords.map(([a, b]) => [a * LNG, b * LAT]);
    const found = new Set();
    for (let s = 0; s + 1 < line.length; s++) {
      const [ax, ay] = line[s], [bx, by] = line[s + 1];
      const x1 = Math.floor(Math.max(ax, bx) / radius) + 1, y1 = Math.floor(Math.max(ay, by) / radius) + 1;
      for (let cx = Math.floor(Math.min(ax, bx) / radius) - 1; cx <= x1; cx++) {
        for (let cy = Math.floor(Math.min(ay, by) / radius) - 1; cy <= y1; cy++) {
          for (const i of cells.get(key(cx, cy)) || []) {
            if (segmentDistance(xs[i], ys[i], ax, ay, bx, by) <= radius) found.add(i);
          }
        }
      }
    }
    return [...found];
  });
}

export function prepare(mains, parcels) {
  const order = flowOrder(mains);
  const combinedAbove = mains.map((m) => m.kind === 'C');
  for (const i of order) if (combinedAbove[i] && mains[i].down >= 0) combinedAbove[mains[i].down] = true;
  return { mains, parcels, order, combinedAbove, near: parcelsNear(mains, parcels) };
}

// Growth runs in a straight line from this year to `by`. `share` is how much of it
// has arrived by HORIZON, and `years` is how long that part takes.
export function growthPace(growth, thisYear) {
  const total = Math.max(1, growth.by - thisYear);
  const years = Math.max(1, Math.min(total, HORIZON - thisYear));
  return { years, share: Math.min(1, years / total) };
}

// Share of the growth due by HORIZON that has arrived by `year`.
export const arrived = (growth, thisYear, year) => clamp((year - thisYear) / growthPace(growth, thisYear).years);

// When added density reaches the trigger, as a fractional year, or null if not by HORIZON.
export function neededYear(density, trigger, years, thisYear) {
  return density > 0 && density >= trigger ? thisYear + (years * trigger) / density : null;
}

// Extra people per parcel: the city total, shared by unused plan capacity.
export function allocateGrowth(parcels, growth, share = 1) {
  const room = parcels.map((p) => {
    if (!p.code) return 0;
    const density = growth[GROUP[p.code]] / 100;
    return Math.max(0, FLOOR_RATIO[p.code] * density * p.area - p.homes);
  });
  const total = room.reduce((a, b) => a + b, 0);
  const people = ((POPULATION * growth.percent) / 100) * share;
  return room.map((r) => (total ? (r / total) * people : 0));
}

// Full-pipe Manning capacity in litres per second (n = 0.013).
export function pipeCapacity(diameter, slope) {
  return (0.312 / 0.013) * (diameter / 1000) ** (8 / 3) * Math.sqrt(slope) * 1000;
}

export function peakFlow(people, hectares, flow) {
  const peaking = 1 + 14 / (4 + Math.sqrt(people / 1000)); // Harmon
  return ((people * flow.litres) / 86400) * peaking + hectares * flow.inflow;
}

export function capacityUse(data, added, flow) {
  const { mains, parcels, order, combinedAbove } = data;
  const floor = parcels.reduce((a, p) => a + p.homes, 0);
  const now = new Float64Array(mains.length), later = new Float64Array(mains.length), land = new Float64Array(mains.length);
  for (const p of parcels) {
    if (p.main < 0) continue;
    const today = (p.homes / floor) * POPULATION + (p.nonres * flow.nonres) / flow.litres;
    now[p.main] += today;
    later[p.main] += today + added[p.index];
    if (p.area < 20000) land[p.main] += p.area / 10000; // skip large parks and institutions
  }
  for (const i of order) {
    const next = mains[i].down;
    if (next < 0) continue;
    now[next] += now[i];
    later[next] += later[i];
    land[next] += land[i];
  }
  // No estimate for pumped or combined flow, or where size or slope is unknown.
  return mains.map((m, i) => {
    if (m.pumped || combinedAbove[i] || !m.slope || !m.diameter) return { now: null, later: null };
    const q = pipeCapacity(m.diameter, m.slope);
    return { now: peakFlow(now[i], land[i], flow) / q, later: peakFlow(later[i], land[i], flow) / q };
  });
}

export function sewerRate(diameter, costs) {
  if (diameter && diameter > 375) return costs.sewerLarge;
  return diameter && diameter > 200 ? costs.sewerMedium : costs.sewerSmall;
}

export function segmentCost(main, distance, costs) {
  const sewer = main.length * sewerRate(main.diameter, costs);
  const water = main.length * main.near[distance] * costs.water;
  return { separate: sewer + water, together: sewer + water - (water * costs.saving) / 100 };
}

export function evaluate(data, settings, thisYear) {
  const { mains, parcels, near } = data;
  const { weights, cutoffs, growth, flow } = settings;
  const { years, share } = growthPace(growth, thisYear);
  const added = allocateGrowth(parcels, growth, share);
  const use = capacityUse(data, added, flow);
  const density = mains.map((m, i) => {
    const hectares = (2 * NEAR * m.length + Math.PI * NEAR ** 2) / 10000;
    return near[i].reduce((a, p) => a + added[p], 0) / hectares;
  });
  const segments = mains.map((m, i) => {
    const needed = neededYear(density[i], cutoffs.trigger, years, thisYear);
    const parts = {
      age: m.year == null ? null : clamp((thisYear - m.year - 20) / 60),
      material: materialConcern(m.material),
      water: m.near[cutoffs.distance],
      growth: needed == null ? 0 : clamp(1 - (needed - thisYear) / Math.max(1, HORIZON - thisYear)), // sooner is higher
      capacity: use[i].later == null ? null : clamp(use[i].later),
    };
    let sum = 0, total = 0;
    for (const k in parts) {
      if (parts[k] == null) continue; // unknowns are left out, not scored as zero
      sum += parts[k] * weights[k];
      total += weights[k];
    }
    const priority = m.year != null && m.year < cutoffs.before && m.near[cutoffs.distance] * 100 >= cutoffs.share && needed != null;
    return { parts, score: total ? (100 * sum) / total : 0, density: density[i], needed, use: use[i], priority };
  });
  const projects = bundle(data, segments, settings).filter((p) => p.length >= cutoffs.minLength);
  const kept = new Set(projects.flatMap((p) => p.mains));
  segments.forEach((s, i) => { s.priority = kept.has(i); });
  return { added, segments, projects };
}

// Join priority segments whose ends are within BUNDLE_GAP metres.
export function bundle({ mains }, segments, { cutoffs, costs }) {
  const chosen = mains.filter((m) => segments[m.index].priority);
  const parent = chosen.map((_, i) => i);
  const root = (i) => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  const cells = new Map();
  chosen.forEach((m, i) => {
    for (const [lng, lat] of [m.coords[0], m.coords[m.coords.length - 1]]) {
      const x = lng * LNG, y = lat * LAT, cx = Math.floor(x / BUNDLE_GAP), cy = Math.floor(y / BUNDLE_GAP);
      for (let a = cx - 1; a <= cx + 1; a++) for (let b = cy - 1; b <= cy + 1; b++) {
        for (const o of cells.get(`${a},${b}`) || []) if (Math.hypot(o.x - x, o.y - y) <= BUNDLE_GAP) parent[root(i)] = root(o.i);
      }
      const k = `${cx},${cy}`;
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push({ x, y, i });
    }
  });
  const groups = new Map();
  chosen.forEach((m, i) => {
    const r = root(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(m);
  });
  const most = (group, field) => {
    const totals = {};
    for (const m of group) if (m[field]) totals[m[field]] = (totals[m[field]] || 0) + m.length;
    return Object.keys(totals).sort((a, b) => totals[b] - totals[a])[0] || '';
  };
  return [...groups.values()].map((group) => {
    const length = group.reduce((a, m) => a + m.length, 0);
    const mean = (f) => group.reduce((a, m) => a + f(m) * m.length, 0) / length;
    const cost = group.map((m) => segmentCost(m, cutoffs.distance, costs));
    const separate = cost.reduce((a, c) => a + c.separate, 0), together = cost.reduce((a, c) => a + c.together, 0);
    const score = mean((m) => segments[m.index].score);
    return {
      id: group.map((m) => m.id).sort()[0],
      street: most(group, 'street') || 'Unnamed street', area: most(group, 'area'),
      mains: group.map((m) => m.index), length, score, benefit: (score * length) / 100,
      waterLength: group.reduce((a, m) => a + m.length * m.near[cutoffs.distance], 0),
      density: mean((m) => segments[m.index].density),
      needed: Math.floor(Math.min(...group.map((m) => segments[m.index].needed))),
      oldest: Math.min(...group.map((m) => m.year)),
      cost: together, saving: separate - together,
    };
  });
}

export const SORTS = {
  benefit: (a, b) => b.benefit - a.benefit,
  needed: (a, b) => a.needed - b.needed || b.benefit - a.benefit,
  score: (a, b) => b.score - a.score,
  length: (a, b) => b.length - a.length,
  cost: (a, b) => a.cost - b.cost,
  growth: (a, b) => b.density - a.density,
};

export function toCsv(projects) {
  const cell = (v) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ['rank', 'needed_by_year', 'project_id', 'street', 'plan_area', 'segments', 'sewer_length_m', 'old_water_main_length_m', 'oldest_install_year', 'score', 'added_people_per_ha', 'assumed_cost', 'assumed_shared_dig_saving'];
  const rows = projects.map((p, i) => [i + 1, p.needed, p.id, p.street, p.area, p.mains.length, Math.round(p.length), Math.round(p.waterLength), p.oldest, p.score.toFixed(1), p.density.toFixed(1), Math.round(p.cost), Math.round(p.saving)]);
  return [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

export function toGeoJson(mains, segments, projects) {
  return {
    type: 'FeatureCollection',
    features: projects.flatMap((p, i) => p.mains.map((k) => ({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: mains[k].coords },
      properties: { project_rank: i + 1, project_id: p.id, project_needed_by: p.needed, street: mains[k].street, plan_area: mains[k].area, main_id: mains[k].id, material: mains[k].material, diameter_mm: mains[k].diameter, install_year: mains[k].year, length_m: mains[k].length, score: +segments[k].score.toFixed(1), added_people_per_ha: +segments[k].density.toFixed(1), estimated_capacity_use: segments[k].use.later == null ? null : +segments[k].use.later.toFixed(2) },
    }))),
  };
}
