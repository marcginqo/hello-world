// What fits on a group of lots under Burnaby Zoning Bylaw 2026. Pure functions: no DOM, no map.

export const RULES = {
  yard: 3, // metres from any lot line (streets 3 m; side and rear 3 m where walls have windows)
  // Clear distance between homes in separate buildings, and the largest floor, by storey range (Tables 4-1.2 and 4-3.3)
  mid: { gap: 15, floor: 1400 }, // storeys 7 to 12
  tall: { gap: 25, floor: 900 }, // storeys 13 and up
  lane: 6, // assumed width of lanes. Spacing is measured from the middle of the lane or street
};
// Tower and slab shapes to try, in metres, none over the largest floor allowed
const TALL = [[30, 30], [36, 25], [36, 22]];
const MID = [[62, 22], [50, 22], [40, 22], [30, 22]];
// Smaller floors to try as well when slimmer buildings are allowed
const SLIM_TALL = [[25, 25], [28, 20]], SLIM_MID = [[24, 18], [18, 18]];
// The same rules with other spacing or yards, to test a change
export const withRules = ({ tall, mid, yard, slim }) => ({ ...RULES, yard, slim, tall: { ...RULES.tall, gap: tall }, mid: { ...RULES.mid, gap: mid } });
export const LOW = 6, PODIUM = 4;
export const DEFAULTS = { home: 65, cover: 50, large: 25 };
const EFFICIENCY = 0.85; // share of floor area inside homes
export const LARGE = 10000; // square metres. Bigger sites need new streets and parks
export const CLASSES = [8, 12, 20, 30, 40];

export const parseLots = (rows) => rows.map(([address, rings, storeys, shops, zone, station, metres, area, strata, rental, homes, worth, tall, floor, stream, status, application, near, value], id) =>
  ({ id, address, rings, storeys, shops, zone, station, metres, area, strata, rental, homes, worth, tall, floor, stream, status, application, near, value }));
export const parseSites = (rows) => rows.map(([lots, rings, storeys, top, base, kind, area, yard, upper, buildings], id) => ({ id, lots, rings, shape: { storeys, top, base, kind, area, yard, upper, buildings } }));

// Metres on a flat plane around Burnaby, accurate to centimetres across a site
const LAT = 111219, LNG = 72826;
export const toXY = ([lng, lat]) => [(lng + 122.98) * LNG, (lat - 49.24) * LAT];
export const toLngLat = ([x, y]) => [x / LNG - 122.98, y / LAT + 49.24];
const box = (rings) => {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const r of rings) for (const [x, y] of r) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
  return [a, b, c, d];
};

// Lots with planar outlines and a coarse index for finding neighbours
export function prepare(lots, others = []) {
  const shapes = lots.map((l) => l.rings.map((r) => r.map(toXY)));
  others.forEach((rings) => shapes.push(rings.map((r) => r.map(toXY))));
  const boxes = shapes.map(box), grid = new Map(), size = 60;
  boxes.forEach((b, i) => {
    for (let x = Math.floor(b[0] / size); x <= Math.floor(b[2] / size); x++) for (let y = Math.floor(b[1] / size); y <= Math.floor(b[3] / size); y++) {
      const k = `${x},${y}`;
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(i);
    }
  });
  const around = (b, m) => {
    const out = new Set();
    for (let x = Math.floor((b[0] - m) / size); x <= Math.floor((b[2] + m) / size); x++) for (let y = Math.floor((b[1] - m) / size); y <= Math.floor((b[3] + m) / size); y++) for (const i of grid.get(`${x},${y}`) || []) out.add(i);
    return [...out];
  };
  return { lots, shapes, boxes, around };
}

// Direction of the longest straight run of outline, so buildings line up with the street
function heading(shapes) {
  const bins = new Float64Array(90), turns = [];
  for (const rings of shapes) for (const r of rings) for (let i = 1; i < r.length; i++) {
    const dx = r[i][0] - r[i - 1][0], dy = r[i][1] - r[i - 1][1], size = Math.hypot(dx, dy);
    const a = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 90;
    bins[Math.floor(a) % 90] += size;
    turns.push([a, size]);
  }
  let best = 0;
  for (let i = 1; i < 90; i++) if (bins[i] > bins[best]) best = i;
  let sum = 0, all = 0; // average the runs within a degree and a half of the winning bin
  for (const [a, size] of turns) { const off = ((a - best - 0.5 + 135) % 90) - 45; if (Math.abs(off) <= 1.5) { sum += off * size; all += size; } }
  return ((best + 0.5 + sum / all) * Math.PI) / 180;
}

// Paint polygons into a grid with even-odd scan lines
function paint(target, rings, value, g) {
  for (const r of rings) {
    const [, y0, , y1] = box([r]);
    for (let j = Math.max(0, Math.floor((y0 - g.y) / g.cell)); j < Math.min(g.h, Math.ceil((y1 - g.y) / g.cell)); j++) {
      const y = g.y + (j + 0.5) * g.cell, xs = [];
      for (let i = 1; i < r.length; i++) {
        const [ax, ay] = r[i - 1], [bx, by] = r[i];
        if (ay > y !== by > y) xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        for (let i = Math.max(0, Math.ceil((xs[k] - g.x) / g.cell - 0.5)); i < Math.min(g.w, (xs[k + 1] - g.x) / g.cell - 0.5); i++) target[j * g.w + i] = value;
      }
    }
  }
}

// Exact distance in metres from every cell to the nearest marked cell (Felzenszwalb and Huttenlocher)
function distance(mark, g) {
  const { w, h } = g, far = 1e9, n = Math.max(w, h), d = new Float64Array(w * h), f = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let i = 0; i < d.length; i++) d[i] = mark(i) ? 0 : far;
  const pass = (len, at) => {
    for (let q = 0; q < len; q++) f[q] = d[at(q)];
    let k = 0;
    v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
    for (let q = 1; q < len; q++) {
      let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * (q - v[k]));
      while (s <= z[k]) { k--; s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * (q - v[k])); }
      v[++k] = q; z[k] = s; z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; d[at(q)] = (q - v[k]) ** 2 + f[v[k]]; }
  };
  for (let x = 0; x < w; x++) pass(h, (q) => q * w + x);
  for (let y = 0; y < h; y++) pass(w, (q) => y * w + q);
  for (let i = 0; i < d.length; i++) d[i] = (Math.sqrt(d[i]) - 0.5) * g.cell; // to the cell's near edge
  return d;
}

// Place as many floors as fit, biggest shape first, keeping `gap` between them
function pack(ok, g, shapes, gap) {
  const { w, h, cell } = g, sum = new Int32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) for (let x = 0, run = 0; x < w; x++) { run += ok[y * w + x]; sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + run; }
  const full = (x, y, a, b) => sum[(y + b) * (w + 1) + x + a] - sum[y * (w + 1) + x + a] - sum[(y + b) * (w + 1) + x] + sum[y * (w + 1) + x] === a * b;
  const placed = [], m = Math.ceil(gap / cell);
  const clear = (x, y, a, b) => placed.every((p) => x >= p.x + p.a + m || p.x >= x + a + m || y >= p.y + p.b + m || p.y >= y + b + m);
  for (const [l, s] of shapes) for (const [p, q] of l === s ? [[l, s]] : [[l, s], [s, l]]) {
    const a = Math.floor(p / cell), b = Math.floor(q / cell);
    for (let y = 0; y + b <= h; y++) for (let x = 0; x + a <= w; x++) if (full(x, y, a, b) && clear(x, y, a, b)) { placed.push({ x, y, a, b }); x += a + m - 1; }
  }
  return placed;
}

// The shape rules: what buildings these lots can hold. `ids` are lot numbers.
export function shape(world, ids, storeys = Math.min(...ids.map((i) => world.lots[i].storeys)), rules = RULES) {
  const lots = ids.map((i) => world.lots[i]), site = ids.map((i) => world.shapes[i]);
  const area = lots.reduce((a, l) => a + l.area, 0);
  const turn = heading(site), c = Math.cos(-turn), s = Math.sin(-turn);
  const spin = (rings) => rings.map((r) => r.map(([x, y]) => [x * c - y * s, x * s + y * c]));
  const own = site.map(spin), b = box(own.flat()), pad = 20;
  const cell = area > 60000 ? 3 : area > 9000 ? 2 : 1;
  const g = { x: b[0] - pad, y: b[1] - pad, cell, w: Math.ceil((b[2] - b[0] + 2 * pad) / cell), h: Math.ceil((b[3] - b[1] + 2 * pad) / cell) };
  const map = new Uint8Array(g.w * g.h); // 0 street, 1 site, 2 next-door lot, 3 lot across a lane or street
  const skip = new Set(ids), beside = new Set(lots.flatMap((l) => l.near.map(([j]) => j)));
  const reach = box(site.flat());
  for (const j of world.around(reach, 20)) if (!skip.has(j)) paint(map, spin(world.shapes[j]), beside.has(j) || (j >= world.lots.length && touches(world.shapes[j], site)) ? 2 : 3, g);
  own.forEach((r) => paint(map, r, 1, g));
  closeSeams(map, g);
  const edge = distance((i) => map[i] !== 1, g), next = distance((i) => map[i] === 2, g), across = distance((i) => map[i] === 3, g);
  const zone = (gap) => map.map((_, i) => (edge[i] >= rules.yard - 0.01 && next[i] >= gap / 2 - 0.01 && across[i] >= (gap + rules.lane) / 2 - 0.01 ? 1 : 0));
  const yard = map.reduce((a, _, i) => a + (edge[i] >= rules.yard - 0.01 ? 1 : 0), 0) * cell * cell;
  const back = ([x, y]) => toLngLat([x * c + y * s, -x * s + y * c]);
  const outline = (p) => [[p.x, p.y], [p.x + p.a, p.y], [p.x + p.a, p.y + p.b], [p.x, p.y + p.b], [p.x, p.y]].map(([x, y]) => back([g.x + x * cell, g.y + y * cell]));
  const sizeOf = (p) => p.a * p.b * cell * cell;

  let kind = 'tall', blocks = [], base = PODIUM, top = storeys;
  if (storeys > 12) blocks = pack(zone(rules.tall.gap), g, rules.slim ? [...TALL, ...SLIM_TALL] : TALL, rules.tall.gap);
  if (!blocks.length && storeys > LOW) { kind = 'mid'; base = LOW; top = Math.min(12, storeys); blocks = pack(zone(rules.mid.gap), g, rules.slim ? [...MID, ...SLIM_MID] : MID, rules.mid.gap); }
  if (!blocks.length) { kind = 'low'; base = LOW; top = Math.min(LOW, storeys); }
  return { storeys, top, base, kind, area, yard, upper: blocks.reduce((a, p) => a + sizeOf(p), 0), blocks: blocks.map(outline) };
}

// Floor area and homes for a shape, under the person's assumptions
export function count(world, ids, m, settings = DEFAULTS) {
  const lots = ids.map((i) => world.lots[i]);
  const low = Math.min(m.yard, (m.area * settings.cover) / 100);
  const lower = Math.max(low, Math.min(m.yard, m.upper)); // the lower floors at least carry the upper ones
  const keep = m.area > LARGE ? 1 - settings.large / 100 : 1;
  const shops = lots.some((l) => l.shops) ? lower * keep : 0; // one floor of shops where the plan asks for commercial
  const floor = (lower * m.base + m.upper * (m.top - m.base)) * keep;
  const homes = Math.max(0, Math.round(((floor - shops) * EFFICIENCY) / settings.home));
  const now = lots.reduce((a, l) => a + l.homes, 0);
  return { ...m, reaches: m.top === m.storeys, floor, shops, ratio: floor / m.area, homes, now, added: homes - now };
}
export const fit = (world, ids, settings) => count(world, ids, shape(world, ids), settings);
const touches = (rings, site) => {
  const near = (p) => site.some((s) => s.some((r) => r.some((q, i) => i && toSegment(p, r[i - 1], q) < 1.5)));
  return rings.some((r) => r.filter(near).length > 1) || site.some((s) => s.some((r) => r.filter((p) => rings.some((o) => o.some((q, i) => i && toSegment(p, o[i - 1], q) < 1.5))).length > 1));
};
function toSegment(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
// True when a line (such as a rail track) crosses or runs within `limit` metres of a site
export const nearLine = (world, ids, lines, limit) => ids.some((i) => {
  const [a, b, c, d] = world.boxes[i];
  return lines.some((line) => line.some((q, k) => {
    if (!k) return false;
    const [p0, p1] = [toXY(line[k - 1]), toXY(q)], n = Math.ceil(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) / 3) || 1;
    for (let t = 0; t <= n; t++) {
      const p = [p0[0] + ((p1[0] - p0[0]) * t) / n, p0[1] + ((p1[1] - p0[1]) * t) / n];
      if (p[0] < a - limit || p[0] > c + limit || p[1] < b - limit || p[1] > d + limit) continue;
      if (world.shapes[i].some((r) => within(p, r) || r.some((v, m) => m && toSegment(p, r[m - 1], v) <= limit))) return true;
    }
    return false;
  }));
});
const within = (p, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > p[1] !== r[j][1] > p[1] && p[0] < ((r[j][0] - r[i][0]) * (p[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
// Hairline gaps between two lots of one site are not lot lines
function closeSeams(map, g) {
  const { w } = g, fix = [];
  for (let i = w; i < map.length - w; i++) if (map[i] !== 1 && ((map[i - 1] === 1 && map[i + 1] === 1) || (map[i - w] === 1 && map[i + w] === 1))) fix.push(i);
  for (const i of fix) map[i] = 1;
}

// Lots a person could add next to a site
export const connected = (world, ids) => {
  const set = new Set(ids), seen = new Set([ids[0]]), queue = [ids[0]];
  while (queue.length) for (const [j] of world.lots[queue.pop()].near) if (set.has(j) && !seen.has(j)) { seen.add(j); queue.push(j); }
  return seen.size === set.size;
};

export const OPEN = (l) => !l.status && l.strata <= 2 && l.stream <= 0.5;

// The new building is already there, so an estimate of what could be built makes no sense
export const DONE = (l) => l.status === 'finished' || l.status === 'likely';

export function describe(world, ids) {
  const lots = ids.map((i) => world.lots[i]);
  const nearest = lots.reduce((a, l) => (l.metres < a.metres ? l : a));
  const worth = lots.filter((l) => l.worth != null);
  return {
    lots, station: nearest.station, metres: nearest.metres,
    titles: lots.reduce((a, l) => a + Math.max(1, l.strata), 0),
    rental: lots.reduce((a, l) => a + (l.rental ? l.homes : 0), 0),
    stream: Math.max(...lots.map((l) => l.stream)),
    value: lots.some((l) => l.value == null) ? null : lots.reduce((a, l) => a + l.value, 0) * 1e4, // assessed dollars, null when a lot has none
    worth: worth.length ? worth.reduce((a, l) => a + l.worth * l.area, 0) / worth.reduce((a, l) => a + l.area, 0) : null,
  };
}

export const siteName = (world, ids) => {
  const streets = new Map();
  for (const i of ids) {
    const m = world.lots[i].address.match(/^(\d+)\S*\s+(.*)$/);
    if (m) { if (!streets.has(m[2])) streets.set(m[2], []); streets.get(m[2]).push(+m[1]); }
  }
  if (!streets.size) return 'Unnamed lot';
  const [street, n] = [...streets].sort((a, b) => b[1].length - a[1].length)[0];
  const lo = Math.min(...n), hi = Math.max(...n);
  return `${lo === hi ? lo : `${lo} to ${hi}`} ${street}`;
};

export function choose(sites, f) {
  return sites.filter((s) => (f.station < 0 || s.about.station === f.station) && s.storeys >= f.storeys && s.about.lots.length <= f.lots && (f.rental || !s.about.rental) && (f.large || s.area <= LARGE) && s.reaches && s.added > 0)
    .sort({ even: (a, b) => (a.money.even ?? Infinity) - (b.money.even ?? Infinity), added: (a, b) => b.added - a.added, easy: (a, b) => a.about.titles - b.about.titles || b.added - a.added, near: (a, b) => a.about.metres - b.about.metres }[f.sort]);
}

const cell = (v) => {
  const t = String(v ?? '');
  const safe = typeof v === 'string' && /^[=+\-@]/.test(t) ? `'${t}` : t;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export const toCsv = (rows) => `${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
