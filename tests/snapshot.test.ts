import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { loadSnapshot, saveSnapshot } from '../server/snapshot.ts';
import { railTripsOf, type StaticData, StopTimes, type Trip, tripFinder } from '../server/static.ts';

let dir = '';
beforeEach(() => void (dir = mkdtempSync(path.join(tmpdir(), 'snapshot-'))));
afterEach(() => rmSync(dir, { recursive: true }));

it('gives back the same timetable', async () => {
  const stopTimes = new StopTimes();
  const trip = (id: string, routeId: string): Trip => {
    const first = stopTimes.length;
    stopTimes.push(100, 0, 1, 'A');
    stopTimes.push(200, 1.5, 2, 'B');
    return { id, routeId, serviceId: 'wk', direction: '1', headsign: 'To B', shapeId: 's', first, count: 2 };
  };
  // Trips need not be in the same order as their rows.
  const [bus, train] = [trip('bus', 'r'), trip('train', 'E')];
  const route = { shortName: '', longName: '', color: '#fff' };
  const base = {
    routes: new Map([['r', { id: 'r', type: 3, ...route }], ['E', { id: 'E', type: 1, ...route }]]),
    trips: new Map([['train', train], ['bus', bus]]), stopTimes,
    stops: new Map([['A', { name: 'Ą', code: '1', lat: 49, lon: -123, parent: '' }]]),
    shapes: new Map([['s', { lons: [-123.123456, -122], lats: [49, 49.1], distances: [0, 1.5] }], ['t', { lons: [1], lats: [2], distances: [3] }]]),
    calendar: { weekly: new Map([['wk', { start: '1', end: '2', days: [true] }]]), added: new Map([['d', new Set(['wk'])]]), removed: new Map() },
  };
  const data: StaticData = { ...base, tripOfRow: tripFinder([bus, train]), railTrips: railTripsOf(base) };
  const info = { checkedAt: 5, lastModified: 'x' };
  const file = path.join(dir, 'a.timetable');
  await saveSnapshot(file, data, info);
  const loaded = (await loadSnapshot(file))!;
  expect(loaded.info).toEqual(info);
  for (const key of ['routes', 'trips', 'stops', 'shapes', 'calendar', 'railTrips'] as const) expect(loaded.data[key]).toEqual(data[key]);
  expect(loaded.data.railTrips).toMatchObject([{ id: 'train', stops: [{ time: 100, stopId: 'A' }, { time: 200, distance: 1.5, stopId: 'B' }] }]);
  expect([0, 1, 2, 3, 4].map((row) => loaded.data.tripOfRow(row)?.id)).toEqual(['bus', 'bus', 'train', 'train', undefined]);
  expect(loaded.data.stopTimes.at('B')).toEqual([{ row: 1, time: 200 }, { row: 3, time: 200 }]);
  expect(loaded.data.stopTimes.schedule(bus)).toEqual(data.stopTimes.schedule(bus));
});

it('ignores files it cannot use', async () => {
  const file = path.join(dir, 'b.timetable');
  expect(await loadSnapshot(file)).toBeNull();
  writeFileSync(file, 'broken');
  expect(await loadSnapshot(file)).toBeNull();
});
