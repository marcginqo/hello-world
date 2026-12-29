import { describe, expect, it } from 'vitest';
import { busStop, type Call, groupCalls } from '../server/arrivals.ts';
import { atKerb } from '../server/motion.ts';
import { StopTimes, type StaticData, type Trip, tripFinder } from '../server/static.ts';
import { serviceDayStart } from '../shared/time.ts';
import { arrivalText } from '../src/describe.ts';

const start = serviceDayStart('20261228');
const NINE = 9 * 3600;
const stopTimes = new StopTimes();
/** Trips from A to B, leaving A at 9:00, 9:10 and so on. */
const trips = [0, 10, 20, 30].map((minutes, i): Trip => {
  const first = stopTimes.length;
  stopTimes.push(NINE + minutes * 60, 0, 1, 'A');
  stopTimes.push(NINE + minutes * 60 + 300, 1, 2, 'B');
  return { id: `t${i}`, routeId: 'r', serviceId: i === 2 ? 'never' : 'daily', direction: '0', headsign: '9 To B', shapeId: '', first, count: 2 };
});
const place = (name: string) => ({ name, code: '50001', lat: 49, lon: -123, parent: '' });
const data: StaticData = {
  routes: new Map([['r', { id: 'r', shortName: '9', longName: '', color: '', type: 3 }]]),
  trips: new Map(trips.map((t) => [t.id, t])), tripOfRow: tripFinder(trips), stopTimes,
  stops: new Map([['A', place('Stop A')], ['B', place('Stop B')]]),
  railTrips: [], shapes: new Map(),
  calendar: {
    weekly: new Map([['daily', { start: '20261201', end: '20270131', days: Array(7).fill(true) }]]), added: new Map(), removed: new Map(),
  },
};
const at = (stop: string, minutes: number, live: [string, number][] = []) =>
  busStop(data, 'translink', stop, new Map(live.map(([id, delay]) => [id, { dayStart: start, delay }])), start + NINE + minutes * 60)!;
const minutesOf = (stop: ReturnType<typeof at>) =>
  stop.groups[0]!.arrivals.map((a) => [(a.time - start - NINE) / 60, a.live]);

describe('next buses at a stop', () => {
  it('gives the next two that run today', () => {
    expect(at('A', 5)).toMatchObject({ name: 'Stop A', code: '50001', groups: [{ route: '9', headsign: 'To B' }] });
    expect(minutesOf(at('A', 5))).toEqual([[10, false], [30, false]]);
  });
  it('leaves out cancelled trips, unless the bus is running or it is about another day', () => {
    const now = start + NINE + 5 * 60;
    const from = (live: Map<string, { dayStart: number; delay: number }>, until: number) =>
      minutesOf(busStop(data, 'translink', 'A', live, now, new Map([['t1', until]]))!);
    expect(from(new Map(), now + 3600)[0]).toEqual([30, false]);
    expect(from(new Map([['t1', { dayStart: start, delay: 60 }]]), now + 3600)[0]).toEqual([11, true]);
    expect(from(new Map(), now + 60)[0]).toEqual([10, false]);
  });
  it('counts in the delay of tracked buses', () => {
    expect(minutesOf(at('A', 5, [['t0', 420]]))).toEqual([[7, true], [10, false]]);
  });
  it('goes on to tomorrow at the end of the day', () => {
    expect(minutesOf(at('A', 31))).toEqual([[1440, false], [1450, false]]);
  });
  it('shows arrivals where every trip ends', () => {
    expect(minutesOf(at('B', 6))).toEqual([[15, false], [35, false]]);
  });
  it('skips doubles and destinations that are hours away', () => {
    const call = (headsign: string, time: number): Call => ({ system: null, route: '', lineId: 'w', headsign, time, live: false, ends: false });
    const groups = groupCalls([call('X', 100), call('X', 101), call('X', 900), call('Y', 600), call('Z', 9000)], 0);
    expect(groups.map((g) => [g.headsign, g.arrivals.map((a) => a.time)])).toEqual([['X', [100, 900]], ['Y', [600]]]);
  });
  it('reads naturally', () => {
    const now = start + NINE;
    expect([20, 240, 7200, 86400].map((s) => arrivalText(now + s, now))).toEqual(['Now', '4 min', '11:00 a.m.', 'Tue 9:00 a.m.']);
  });
});

it('draws stops at the right-hand kerb', () => {
  const eastward = { lons: [-123, -122.99], lats: [49, 49], distances: [0, 1] };
  const westward = { lons: [-122.99, -123], lats: [49, 49], distances: [0, 1] };
  const onLine = { lon: -122.995, lat: 49 };
  expect((atKerb(eastward, onLine, 0.5).lat - 49) * 111_320).toBeCloseTo(-6);
  expect((atKerb(westward, onLine, 0.5).lat - 49) * 111_320).toBeCloseTo(6);
  const already = { lon: -122.995, lat: 49 - 10 / 111_320 };
  expect(atKerb(eastward, already, 0.5)).toBe(already);
});
