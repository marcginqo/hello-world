// Regroup every lot under other spacing and yard rules, for the city view. Writes web/data/rules.json. Uses all processor cores but one.
import fs from 'node:fs';
import os from 'node:os';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import * as M from '../web/model.js';
import { group } from './group.mjs';

const read = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url)));
const load = () => M.prepare(M.parseLots(read('../web/data/lots.json')), read('../web/data/others.json'));
const OPTIONS = { tall: [15, 20, 25, 30], mid: [9, 12, 15, 18], yard: [2, 3, 4], slim: [0, 1] };

if (!isMainThread) {
  const world = load();
  parentPort.on('message', ([part, gap, yard, slim]) => {
    // Tower spacing only matters above 12 storeys and mid-rise spacing only up to 12, so the two are worked out apart
    const rules = M.withRules({ tall: M.RULES.tall.gap, mid: M.RULES.mid.gap, yard, slim, [part]: gap });
    const g = group(world, rules, (l) => (l.storeys > 12) === (part === 'tall'));
    const homes = (ids) => M.count(world, ids, M.shape(world, ids, undefined, rules)).homes;
    parentPort.postMessage([`${part}-${gap}-${yard}-${slim}`, { alone: g.alone, groups: g.sites.map((ids) => [homes(ids), ...ids]) }]);
  });
} else {
  const jobs = ['mid', 'tall'].flatMap((part) => OPTIONS[part].flatMap((gap) => OPTIONS.yard.flatMap((yard) => OPTIONS.slim.map((slim) => [part, gap, yard, slim])))), total = jobs.length;
  const runs = {};
  await Promise.all(Array.from({ length: Math.min(total, Math.max(1, os.cpus().length - 1)) }, () => new Promise((done, fail) => {
    const w = new Worker(new URL(import.meta.url));
    const next = () => { const j = jobs.shift(); if (j) w.postMessage(j); else { w.terminate(); done(); } };
    w.on('error', fail);
    w.on('message', ([key, run]) => { runs[key] = run; console.log(`${Object.keys(runs).length}/${total} ${key}: ${run.alone.length} alone, ${run.groups.length} groups`); next(); });
    next();
  })));
  // What is already happening around each station
  const { lots } = load(), stations = read('../web/data/context.json').stations;
  const homesIn = new Map(read('../../growth-renewal-planner/web/data/applications.json').map((a) => [a[0], a[3]]));
  const progress = stations.map((_, s) => {
    const here = lots.filter((l) => l.station === s), sum = (list, f) => list.reduce((a, l) => a + f(l), 0);
    const files = [...new Set(here.filter((l) => l.status === 'application').map((l) => l.application))].filter((f) => lots.find((l) => l.application === f && l.status === 'application').station === s);
    return { finished: sum(here.filter(M.DONE), (l) => l.homes), approved: here.filter((l) => l.status === 'approved').length, files: files.length, applied: files.reduce((a, f) => a + (homesIn.get(f) || 0), 0), rental: sum(here.filter((l) => M.OPEN(l) && l.rental), (l) => l.homes) };
  });
  const sorted = Object.fromEntries(Object.keys(runs).sort().map((k) => [k, runs[k]]));
  fs.writeFileSync(new URL('../web/data/rules.json', import.meta.url), JSON.stringify({ options: OPTIONS, progress, runs: sorted }));
}
