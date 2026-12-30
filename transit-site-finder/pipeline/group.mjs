// Group neighbouring lots into the smallest sites that can hold their planned height, under a set of shape rules.
import * as M from '../web/model.js';

const MOST = 14;
// Lots are only grouped with lots of the same planned height and use. Rental buildings stay separate from other lots.
const kind = (l) => `${l.storeys}/${l.shops}/${l.rental}`;

export function group(world, rules = M.RULES, wanted = () => true) {
  const { lots } = world, sites = [];
  const open = lots.filter((l) => M.OPEN(l) && wanted(l)).map((l) => l.id), free = new Set(open);
  const joins = (i, pool) => lots[i].near.filter(([j]) => pool.has(j) && kind(lots[j]) === kind(lots[i]));
  const works = (ids) => { const s = M.shape(world, ids, undefined, rules); return s.top === s.storeys; };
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
  const alone = open.filter((i) => lots[i].area > 500 && works([i]));
  return { open, alone, sites: good, moved, left, dropped: sites.length - good.length };
}
