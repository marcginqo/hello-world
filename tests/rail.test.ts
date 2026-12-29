import { describe, expect, it } from 'vitest';
import { RailTimetable, runsOn } from '../server/rail.ts';
import { parseGtfsTime, StopTimes, type StaticData } from '../server/static.ts';
import { serviceDayStart } from '../shared/time.ts';

const days = [false, true, true, true, true, true, false];

const data: StaticData = {
  routes: new Map([['E', { id: 'E', shortName: '', longName: 'Expo Line', color: '#0033a0', type: 1 }]]),
  trips: new Map(),
  tripOfRow: () => undefined,
  stopTimes: new StopTimes(),
  stops: new Map([
    ['1', { name: 'Alpha Station @ Platform 1', code: '', lat: 49, lon: -123, parent: '' }],
    ['2', { name: 'Beta Station Eastbound', code: '', lat: 49, lon: -122.9, parent: '' }],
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
  it('keeps a SeaBus at its dock before it sails, but no train', () => {
    const ferry = new RailTimetable({ ...data, routes: new Map([['E', { ...data.routes.get('E')!, longName: 'SeaBus', type: 4 }]]) });
    const sails = start + 24 * 3600 + 10 * 60;
    expect(ferry.trainsAt(sails - 200)).toHaveLength(0);
    const [boat] = ferry.trainsAt(sails - 120);
    expect(boat).toMatchObject({ nextStation: 'Alpha', nextArrival: sails });
    // It knows where it will head, and leaves on time.
    expect(boat!.path[0]).toBe(120);
    // Its stern is at the dock, so the bow is a boat's length out.
    expect((boat!.lon + 123) * 100).toBeCloseTo(0.045, 5);
    expect(boat!.path.at(-3)).toBe(180);
    expect(ferry.linesAt(sails, [])[0]!.kind).toBe('ferry');
  });
  it('shows the next SeaBus only once the one before it has arrived', () => {
    const [out] = data.railTrips as [(typeof data.railTrips)[number]];
    const back = { ...out, id: 'back', stops: [{ ...out.stops[1]!, time: out.stops[1]!.time + 60 }, { ...out.stops[0]!, distance: 20, time: out.stops[1]!.time + 660 }] };
    const ferry = new RailTimetable({ ...data, routes: new Map([['E', { ...data.routes.get('E')!, type: 4 }]]), railTrips: [out, back] });
    const arrives = start + 24 * 3600 + 20 * 60;
    expect(ferry.trainsAt(arrives - 5).map((t) => t.id)).toEqual(['20261228:t']);
    expect(ferry.trainsAt(arrives + 5).map((t) => t.id)).toEqual(['20261228:back']);
  });
  it('finds the next departure', () => {
    expect(rail.linesAt(start, [])[0]!.nextDeparture).toBe(start + 24 * 3600 + 10 * 60);
  });
  it('lists the next trains at a station, but not those that end there', () => {
    const due = start + 24 * 3600 + 10 * 60;
    expect(rail.station('Alpha', due - 60)!.groups[0]).toMatchObject({ lineId: 'E', headsign: 'Beta', arrivals: [{ time: due, live: false }, {}] });
    // Nothing leaves Beta, so there the arrivals are shown.
    expect(rail.station('Beta', due)!.groups[0]!.arrivals[0]!.time).toBe(due + 600);
    expect(rail.station('Gamma', due)).toBeNull();
  });
});
