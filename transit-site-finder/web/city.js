// The city view: how many lots can reach their planned height under a set of shape rules. Pure functions: no DOM, no map.
import { OPEN, RULES } from './model.js';

export const TODAY = { tall: RULES.tall.gap, mid: RULES.mid.gap, yard: RULES.yard, slim: 0 };
export const same = (a, b) => Object.keys(TODAY).every((k) => a[k] === b[k]);
export const ALONE = 1, JOINED = 2, STUCK = 3;

// Lots up to 12 storeys and taller ones follow different spacing rules, so their results are stored apart
export function result(world, data, r) {
  const parts = [`mid-${r.mid}-${r.yard}-${r.slim}`, `tall-${r.tall}-${r.yard}-${r.slim}`].map((k) => data.runs[k]);
  const state = new Uint8Array(world.lots.length), groups = parts.flatMap((p) => p.groups.map(([homes, ...lots]) => ({ homes, lots }))), groupOf = new Map();
  for (const l of world.lots) if (OPEN(l)) state[l.id] = STUCK;
  for (const g of groups) for (const i of g.lots) { state[i] = JOINED; groupOf.set(i, g); }
  for (const p of parts) for (const i of p.alone) state[i] = ALONE;
  return { state, groups, groupOf };
}

// Totals for one station, or for all of them when station is below 0
export function totals(world, res, station = -1) {
  const t = { open: 0, alone: 0, joined: 0, stuck: 0, added: 0, sites: 0, lots: 0 }, sizes = [];
  for (const l of world.lots) {
    if (station >= 0 && l.station !== station) continue;
    const s = res.state[l.id];
    if (s) { t.open++; t[s === ALONE ? 'alone' : s === JOINED ? 'joined' : 'stuck']++; }
  }
  for (const g of res.groups) {
    if (station >= 0 && home(world, g) !== station) continue;
    t.sites++; t.lots += g.lots.length; sizes.push(g.lots.length);
    t.added += g.homes - g.lots.reduce((a, i) => a + world.lots[i].homes, 0);
  }
  t.typical = sizes.sort((a, b) => a - b)[sizes.length >> 1] ?? 0;
  return t;
}
// A site belongs to the station nearest to any of its lots
const home = (world, g) => world.lots[g.lots.reduce((a, i) => (world.lots[i].metres < world.lots[a].metres ? i : a))].station;
