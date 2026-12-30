// Suggested sites under today's rules. Writes raw/sites.json for outline.py.
import fs from 'node:fs';
import * as M from '../web/model.js';
import { group } from './group.mjs';

const at = (n) => new URL(`../web/data/${n}.json`, import.meta.url);
const world = M.prepare(M.parseLots(JSON.parse(fs.readFileSync(at('lots')))), JSON.parse(fs.readFileSync(at('others'))));
const { open, alone, sites, moved, left, dropped } = group(world);
fs.writeFileSync(new URL('../raw/sites.json', import.meta.url), JSON.stringify(sites.map((ids) => {
  const s = M.shape(world, ids);
  return [ids, s.storeys, s.top, s.base, s.kind, Math.round(s.area), Math.round(s.yard), Math.round(s.upper), s.blocks.length];
})));
console.log(`${alone.length} of ${open.length} open lots reach their planned height alone`);
console.log(`${sites.length} sites, ${moved} leftovers added, ${left.length} open lots cannot reach their planned height, ${dropped} dropped`);
