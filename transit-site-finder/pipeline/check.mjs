// Compare the estimate with homes proposed in real rezoning applications. Writes web/data/meta.json.
import fs from 'node:fs';
import * as M from '../web/model.js';

const read = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url)));
const world = M.prepare(M.parseLots(read('../web/data/lots.json')), read('../web/data/others.json'));
const rows = [];
for (const [file, where, , homes, , , , , , on] of read('../../growth-renewal-planner/web/data/applications.json')) {
  const ids = world.lots.filter((l) => l.application === file).map((l) => l.id);
  // Whole sites only: an application for part of a lot cannot be compared with the whole lot
  if (homes < 20 || !ids.length || ids.length < on.length || /portion|ptn/i.test(where) || !M.connected(world, ids)) continue;
  const f = M.fit(world, ids);
  if (f.area > M.LARGE) continue;
  rows.push([file, where.slice(0, 40), homes, f.homes, f.homes / homes]);
}
const r = rows.map((x) => x[4]).sort((a, b) => a - b), q = (p) => r[Math.floor((r.length - 1) * p)];
const near = r.filter((x) => x >= 2 / 3 && x <= 1.5).length;
console.log(rows.map((x) => x.join(' | ')).join('\n'));
const checked = `Partly. For ${r.length} real rezoning applications on whole sites under 1 hectare, the middle estimate is ${q(.5).toFixed(2)} times the homes proposed. ${near} of the ${r.length} are between two thirds and one and a half times the real number. The furthest are ${r[0].toFixed(1)} and ${r.at(-1).toFixed(1)} times it. Most of those projects were designed under the earlier rules, and some were approved at heights above the plan. Treat a single site as a rough guide.`;
console.log(checked, q(.25), q(.75));
fs.writeFileSync(new URL('../web/data/meta.json', import.meta.url), JSON.stringify({ built: new Date().toISOString().slice(0, 10), checked }));
