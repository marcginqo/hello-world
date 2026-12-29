// Flood estimates. Pure functions: no DOM, no map.

// Rainfall in mm for Metro Vancouver zone 5 (GHD 2025), by duration in minutes.
export const DURATIONS = [5, 10, 15, 30, 60, 120, 360, 720, 1440];
const MEAN = [3.68, 5.65, 6.8, 9.37, 13.09, 19.4, 38.68, 57.62, 80.93];
const GROWTH = {
  2: [0.8991, 0.8887, 0.8829, 0.8719, 0.9018, 0.9522, 0.9848, 0.9845, 0.968],
  5: [1.2791, 1.2508, 1.2443, 1.1987, 1.1943, 1.1931, 1.2032, 1.2164, 1.2227],
  10: [1.5608, 1.5345, 1.5334, 1.4819, 1.4318, 1.3556, 1.3247, 1.3449, 1.3768],
  25: [1.9553, 1.9524, 1.9677, 1.9395, 1.7931, 1.5644, 1.4561, 1.4834, 1.5564],
  50: [2.2785, 2.3119, 2.3482, 2.3695, 2.1138, 1.7218, 1.5399, 1.5714, 1.6795],
  100: [2.6276, 2.7168, 2.7836, 2.8919, 2.4847, 1.8802, 1.613, 1.6479, 1.7938],
  200: [3.006, 3.1741, 3.2832, 3.528, 2.9149, 2.0402, 1.6771, 1.7148, 1.9004],
};
export const RETURNS = [2, 5, 10, 25, 50, 100, 200];
// Moderate scenario multipliers for 24-hour rain, used here for every duration.
export const CLIMATE = {
  now: { 2: 1, 5: 1, 10: 1, 25: 1, 50: 1, 100: 1, 200: 1 },
  2055: { 2: 1.12, 5: 1.12, 10: 1.16, 25: 1.23, 50: 1.31, 100: 1.34, 200: 1.37 },
  2085: { 2: 1.3, 5: 1.32, 10: 1.32, 25: 1.33, 50: 1.35, 100: 1.39, 200: 1.42 },
};
export const RISES = [0.5, 1, 1.5, 2, 2.5, 3];
export const LEVELS = [2, 2.5, 3, 3.5, 4, 4.5, 5];
export const TOUCH = 0.1; // metres of water at the wall before a building counts

export const DEFAULTS = {
  source: 'rain',
  rain: { years: 100, climate: 'now', drains: 50 },
  creek: { rise: 1 },
  river: { level: 4, dikes: 0 },
};

export function rainfall({ years, climate }) {
  return MEAN.map((m, i) => m * GROWTH[years][i] * CLIMATE[climate][years]);
}

// mm per hour for a given duration, straight line on log axes
export function intensity(rain, minutes) {
  const t = Math.min(1440, Math.max(5, minutes));
  let i = 0;
  while (i < DURATIONS.length - 2 && t > DURATIONS[i + 1]) i++;
  const a = Math.log((rain[i] / DURATIONS[i]) * 60), b = Math.log((rain[i + 1] / DURATIONS[i + 1]) * 60);
  const f = (Math.log(t) - Math.log(DURATIONS[i])) / (Math.log(DURATIONS[i + 1]) - Math.log(DURATIONS[i]));
  return Math.exp(a + f * (b - a));
}

// The city's manual raises runoff by 20% for a 100-year storm, up to 0.95.
export const runoffFactor = (years) => (years >= 100 ? 1.2 : 1);

export const parseHollows = (rows) => rows.map(([place, lng, lat, area, depth, volumes, catchment, runoff, rate, down, near, rings], id) =>
  ({ id, place, lng, lat, area, depth, volumes, catchment, runoff, rate, down, near, rings }));
export const parseBuildings = (rows) => rows.map(([address, hollow, sill, hand, creek, ground, reach, street, ring], id) =>
  ({ id, address, hollow, sill, hand, creek, ground, reach, street, ring }));
export const parsePipes = (rows) => rows.map(([street, diameter, year, length, capacity, ca, minutes, drains, line], id) =>
  ({ id, street, diameter, year, length, capacity, ca, minutes, drains, line }));
export const parseLots = (rows) => rows.map(([address, lng, lat, ground, peat, pipe, buildings], id) =>
  ({ id, address, lng, lat, ground, peat: !!peat, pipe, buildings }));

// Rain left on the surface, in mm, for the duration that leaves the most.
export function surplus(rain, runoff, drainRate) {
  let most = 0, minutes = 0;
  rain.forEach((mm, i) => {
    const left = mm * runoff - (drainRate * DURATIONS[i]) / 60;
    if (left > most) [most, minutes] = [left, DURATIONS[i]];
  });
  return { mm: most, minutes };
}

export function levelFor(volumes, depth, volume) {
  const last = volumes.length - 1;
  if (volume >= volumes[last]) return depth;
  let i = 0;
  while (volume > volumes[i + 1]) i++;
  const span = volumes[i + 1] - volumes[i];
  return (depth * (i + (span ? (volume - volumes[i]) / span : 0))) / last;
}

// Fill every hollow, passing what does not fit to the next one down.
export function fillHollows(hollows, settings) {
  const rain = rainfall(settings), f = runoffFactor(settings.years);
  const waiting = hollows.map(() => 0);
  for (const h of hollows) if (h.down >= 0) waiting[h.down]++;
  const queue = hollows.filter((h) => !waiting[h.id]).map((h) => h.id);
  const inflow = hollows.map((h) => (surplus(rain, Math.min(0.95, h.runoff * f), (h.rate * settings.drains) / 100).mm / 1000) * h.catchment);
  const water = hollows.map(() => 0);
  const seen = hollows.map(() => false);
  const settle = (id) => {
    const h = hollows[id];
    seen[id] = true;
    water[id] = levelFor(h.volumes, h.depth, inflow[id]);
    const over = inflow[id] - h.volumes[h.volumes.length - 1];
    if (h.down < 0 || h.down === id) return;
    if (over > 0 && !seen[h.down]) inflow[h.down] += over;
    if (--waiting[h.down] === 0) queue.push(h.down);
  };
  while (queue.length) settle(queue.pop());
  for (const h of hollows) if (!seen[h.id]) settle(h.id); // hollows that drain in a ring
  return water;
}

export function pipeLoad(pipes, settings) {
  const rain = rainfall(settings), f = runoffFactor(settings.years);
  return pipes.map((p) => (p.ca * f * intensity(rain, p.minutes)) / 360 / p.capacity);
}

// Depth of water at each building's lowest wall, 0 if dry.
export function buildingDepths(data, settings, water) {
  const { source, creek, river } = settings;
  return data.buildings.map((b) => {
    if (source === 'rain') return b.hollow < 0 ? 0 : Math.max(0, water[b.hollow] - b.sill);
    if (source === 'creek') return b.hand == null ? 0 : Math.max(0, creek.rise - b.hand);
    if (b.ground == null || (river.dikes && b.reach > river.level)) return 0;
    return Math.max(0, river.level - b.ground);
  });
}

// Places to check, most buildings first.
export function places(data, settings, water, depths) {
  const groups = new Map();
  data.buildings.forEach((b, i) => {
    if (depths[i] < TOUCH) return;
    const key = settings.source === 'rain' ? b.hollow : settings.source === 'creek' ? b.creek : b.street;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(i);
  });
  return [...groups].map(([key, list]) => {
    const h = settings.source === 'rain' ? data.hollows[key] : null;
    return { key, name: h ? h.place : key, buildings: list, deepest: Math.max(...list.map((i) => depths[i])), hollow: h, water: h ? water[key] : null };
  }).sort((a, b) => b.buildings.length - a.buildings.length || b.deepest - a.deepest);
}

export function streetPipes(data, load) {
  const groups = new Map();
  data.pipes.forEach((p, i) => {
    if (load[i] <= 1) return;
    const g = groups.get(p.street) || { name: p.street, length: 0, worst: 0, pipes: [] };
    g.length += p.length;
    g.worst = Math.max(g.worst, load[i]);
    g.pipes.push(i);
    groups.set(p.street, g);
  });
  return [...groups.values()].sort((a, b) => b.length - a.length);
}

export function evaluate(data, settings) {
  const water = fillHollows(data.hollows, settings.rain);
  const load = pipeLoad(data.pipes, settings.rain);
  const depths = buildingDepths(data, settings, water);
  return { water, load, depths, places: places(data, settings, water, depths), streets: streetPipes(data, load) };
}

const cell = (v) => {
  const t = String(v ?? '');
  const safe = typeof v === 'string' && /^[=+\-@]/.test(t) ? `'${t}` : t;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export const toCsv = (rows) => `${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
