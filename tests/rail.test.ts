import { describe, expect, it } from 'vitest';
import { RailTimetable, runsOn } from '../server/rail.ts';
import { parseGtfsTime, StopTimes, type StaticData } from '../server/static.ts';
import { serviceDayStart } from '../shared/time.ts';

const days = [false, true, true, true, true, true, false];

const data: StaticData = {
  routes: new Map([['E', { id: 'E', shortName: '', longName: 'Expo Line', color: '#0033a0', type: 1 }]]),
  trips: new Map(),
  stopTimes: new StopTimes(),
  stops: new Map([
    ['1', { name: 'Alpha Station @ Platform 1', lat: 49, lon: -123, parent: '' }],
    ['2', { name: 'Beta Station Eastbound', lat: 49, lon: -122.9, parent: '' }],
  ]),
  railTrips: [{
    id: 't', routeId: 'E', serviceId: 'wk', headsign: 'Expo Line To Beta', direction: '0', shapeId: 's',
    stops: [
      { time: parseGtfsTime('24:10:00'), distance: 0, stopId: '1' },
      { time: parseGtfsTime('24:20:00'), distance: 10, stopId: '2' },
    ],
  }],
  shapes: new Map([['s', { lons: [-123, -122.9], lats: [49, 49], distances: [0, 10] }]]),
  calendar: {
    weekly: new Map([['wk', { start: '20260907', end: '20270418', days }]]),
    added: new Map([['20270102', new Set(['wk'])]]),
    removed: new Map([['20261225', new Set(['wk'])]]),
  },
};

describe('service calendar', () => {
  it('applies weekdays, date range and exceptions', () => {
    expect(runsOn(data.calendar, 'wk', '20261228')).toBe(true); // Monday
    expect(runsOn(data.calendar, 'wk', '20261227')).toBe(false); // Sunday
    expect(runsOn(data.calendar, 'wk', '20261225')).toBe(false); // removed Friday
    expect(runsOn(data.calendar, 'wk', '20270102')).toBe(true); // added Saturday
    expect(runsOn(data.calendar, 'wk', '20270420')).toBe(false); // expired
  });
});

describe('train positions', () => {
  const rail = new RailTimetable(data);
  const start = serviceDayStart('20261228');

  it('places a train after midnight on the previous service day', () => {
    const [train, ...others] = rail.trainsAt(start + 24 * 3600 + 15 * 60);
    expect(others).toHaveLength(0);
    expect(train!.lon).toBeCloseTo(-122.95, 5);
    expect(train!.path.at(-3)).toBe(60);
    expect(train!.path.at(-2)).toBeCloseTo(-122.94, 5);
    expect(train).toMatchObject({ headsign: 'Beta', nextStation: 'Beta' });
  });
  it('shows nothing before departure or after arrival', () => {
    expect(rail.trainsAt(start + 24 * 3600 + 9 * 60)).toHaveLength(0);
    expect(rail.trainsAt(start + 24 * 3600 + 20 * 60)).toHaveLength(0);
  });
  it('finds the next departure', () => {
    expect(rail.linesAt(start, [])[0]!.nextDeparture).toBe(start + 24 * 3600 + 10 * 60);
  });
});
