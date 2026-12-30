// Group neighbouring lots into the smallest sites that can hold their planned height. Writes raw/sites.json for outline.py.
import fs from 'node:fs';
import * as M from '../web/model.js';

const at = (n) => new URL(`../web/data/${n}.json`, import.meta.url);
const world = M.prepare(M.parseLots(JSON.parse(fs.readFileSync(at('lots')))), JSON.parse(fs.readFileSync(at('others'))));
const { lots } = world, MOST = 14;
// Lots are only grouped with lots of the same planned height and use. Rental buildings stay separate from other lots.
const kind = (l) => `${l.storeys}/${l.shops}/${l.rental}`;
const free = new Set(lots.filter(M.OPEN).map((l) => l.id));
const joins = (i, pool) => lots[i].near.filter(([j]) => pool.has(j) && kind(lots[j]) === kind(lots[i]));
const works = (ids) => { const s = M.shape(world, ids); return s.top === s.storeys; };
const sites = [];

const order = [...free].sort((a, b) => joins(a, free).length - joins(b, free).length || lots[b].area - lots[a].area);
for (const seed of order) {
  if (!free.has(seed)) continue;
  let group = [seed], area = lots[seed].area, ok = area > 500 && works(group);
  while (!ok && group.length < MOST) {
    // Take the neighbour that shares the most boundary with the group for its size: it keeps sites compact
    const shared = new Map();
    for (const i of group) for (const [j, m] of joins(i, free)) if (!group.includes(j)) shared.set(j, (shared.get(j) || 0) + m);
    if (!shared.size) break;
    const [next] = [...shared].sort((a, b) => b[1] / Math.sqrt(lots[b[0]].area) - a[1] / Math.sqrt(lots[a[0]].area))[0];
    group.push(next);
    area += lots[next].area;
    ok = area > 500 && works(group);
  }
  if (!ok) continue;
  for (const i of [...group]) { // drop lots that turned out not to be needed
    const rest = group.filter((x) => x !== i);
    if (rest.length && M.connected(world, rest) && works(rest)) group = rest;
  }
  group.forEach((i) => free.delete(i));
  sites.push(group);
}
// Do not strand small leftovers: give a lot that cannot work alone to the site it shares the most boundary with
const owner = new Map(sites.flatMap((s, k) => s.map((i) => [i, k])));
let left = [...free], moved = 0;
for (let again = true; again;) {
  again = false;
  for (const i of left) {
    if (owner.has(i)) continue;
    const next = lots[i].near.filter(([j]) => owner.has(j) && kind(lots[j]) === kind(lots[i]) && sites[owner.get(j)].length < MOST).sort((a, b) => b[1] - a[1])[0];
    if (next && lots[i].area < 1500) { const k = owner.get(next[0]); sites[k].push(i); owner.set(i, k); moved++; again = true; }
  }
}
left = left.filter((i) => !owner.has(i));
const good = sites.filter((s) => works(s));
fs.writeFileSync(new URL('../raw/sites.json', import.meta.url), JSON.stringify(good.map((ids) => {
  const s = M.shape(world, ids);
  return [ids, s.storeys, s.top, s.base, s.kind, Math.round(s.area), Math.round(s.yard), Math.round(s.upper), s.blocks.length];
})));
const alone = lots.filter((l) => M.OPEN(l));
console.log(`${alone.filter((l) => l.area > 500 && works([l.id])).length} of ${alone.length} open lots reach their planned height alone`);
console.log(`${good.length} sites from ${owner.size} lots, ${moved} leftovers added, ${left.length} open lots cannot reach their planned height, ${sites.length - good.length} dropped`);
