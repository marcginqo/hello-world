import GtfsRealtime from 'gtfs-realtime-bindings';
import { describe, expect, it } from 'vitest';
import { cancelledTrips, currentAlerts, decodeAlerts } from '../server/alerts.ts';
import type { StaticData } from '../server/static.ts';
import type { Bus, Train } from '../shared/types.ts';
import { alertsForStop, alertsForVehicle, searchAlerts, sections } from '../src/alerts.ts';

const NOW = 1_800_000_000;
const route = (id: string, shortName: string, type: number) => [id, { id, shortName, longName: '', color: '', type }] as const;
const data = {
  routes: new Map([route('r99', '99', 3), route('r8', '8', 3), route('expo', '', 1), route('wce', '', 2)]), trips: new Map(), stops: new Map([['s1', { name: 'West Blvd @ 46 Ave', code: '60547' }]]),
} as unknown as StaticData;

const { FeedMessage } = GtfsRealtime.transit_realtime;
const feedOf = (alerts: object[]) => {
  const entity = alerts.map((alert, i) => ({ id: `${i}`, alert }));
  // Through real bytes, as the decoder treats missing fields differently.
  const bytes = FeedMessage.encode(FeedMessage.fromObject({ header: { gtfsRealtimeVersion: '2.0' }, entity })).finish();
  return decodeAlerts(bytes);
};
const read = (...alerts: object[]) =>
  currentAlerts(feedOf(alerts), 'translink', data, NOW, (id) => (id === 'platform' ? 'Main Street' : null));
const words = (text: string) => ({ translation: [{ text }] });

describe('service alerts', () => {
  it('are only those in force, worst first', () => {
    const alerts = read(
      { headerText: words('Moved'), effect: 'STOP_MOVED' },
      { headerText: words('Over'), activePeriod: [{ start: 1, end: NOW - 1 }] },
      { headerText: words('Later'), activePeriod: [{ start: NOW + 9 }] },
      { headerText: words('Closed'), effect: 'NO_SERVICE', activePeriod: [{ start: 1, end: 2 }, { start: NOW - 5, end: NOW + 60 }] },
      { headerText: words('Forever'), activePeriod: [{ start: 1, end: NOW + 5000 * 86400 }] },
    );
    expect(alerts.map((a) => [a.title, a.until])).toEqual([
      ['Closed', NOW + 60], ['Moved', null], ['Forever', null],
    ]);
  });
  it('join messages sent once per route and read as plain text', () => {
    const message = { headerText: words('Detour'), descriptionText: words('<p>Via 1st &amp; Main</p><p>Until&nbsp;Monday</p>') };
    const alerts = read({ ...message, informedEntity: [{ routeId: 'r99' }] }, { ...message, informedEntity: [{ routeId: 'r8' }, { routeId: 'gone' }] });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.detail).toBe('Via 1st & Main\nUntil Monday');
    expect(alerts[0]!.routes.map((r) => r.route)).toEqual(['8', '99']);
  });
  it('belong to the stop they name, not to the whole route', () => {
    const [alert] = read({ headerText: words('Stop 60547 Southbound West Blvd is closed.'), informedEntity: [{ routeId: 'r8' }] });
    expect(alert).toMatchObject({ stops: ['translink:s1'], places: ['West Blvd @ 46 Ave'], routes: [{ route: '8', whole: false }] });
  });
  it('tell which trips are cancelled, only when it is clear for how long', () => {
    const trip = (tripId: string, effect: string, end?: number) =>
      ({ headerText: words(tripId), effect, activePeriod: [{ start: 1, end }], informedEntity: [{ trip: { tripId, routeId: 'r8' } }] });
    const all = [trip('a', 'NO_SERVICE', NOW + 60), trip('b', 'DETOUR', NOW + 60), trip('c', 'NO_SERVICE'), trip('d', 'NO_SERVICE', NOW - 1)];
    expect([...cancelledTrips(feedOf(all), NOW)]).toEqual([['a', NOW + 60]]);
    const alerts = read(...all);
    expect(alerts[0]).toMatchObject({ trips: ['a'], routes: [{ whole: false }] });
    expect(sections(alerts).map((s) => s.name)).toEqual(['Bus routes']);
  });
  it('can be searched by route or by words', () => {
    const alerts = read({ headerText: words('8 detour'), informedEntity: [{ routeId: 'r8' }] }, { headerText: words('Elevator closed at 88 St'), informedEntity: [{ stopId: 's1' }] });
    const titles = (query: string) => searchAlerts(alerts, query).map((a) => a.title);
    expect([titles('8'), titles('west blvd'), titles('ELEVATOR'), titles(' '), titles('zz')].map((t) => t.length)).toEqual([1, 1, 1, 2, 0]);
  });
  it('reach the vehicles and stops they are about', () => {
    const alerts = read(
      { headerText: words('Route'), informedEntity: [{ routeId: 'r99' }] },
      { headerText: words('One stop'), informedEntity: [{ routeId: 'r99', stopId: 'a' }] },
      { headerText: words('SkyTrain'), informedEntity: [{ routeType: 1 }] },
      { headerText: words('Elevator'), informedEntity: [{ stopId: 'platform' }] },
    );
    const titles = (found: typeof alerts) => found.map((a) => a.title);
    expect(titles(alertsForVehicle(alerts, { system: 'translink', route: '99' } as Bus))).toEqual(['Route']);
    expect(titles(alertsForVehicle(alerts, { system: 'bctransit', route: '99' } as Bus))).toEqual([]);
    expect(titles(alertsForVehicle(alerts, { lineId: 'expo' } as Train))).toEqual(['SkyTrain']);
    expect(titles(alertsForVehicle(alerts, { lineId: 'wce' } as Train))).toEqual([]);
    const group = { system: 'translink' as const, route: '99', lineId: null, headsign: '', arrivals: [] };
    expect(titles(alertsForStop(alerts, { id: 'translink:a', groups: [group] }))).toEqual(['One stop', 'Route']);
    expect(titles(alertsForStop(alerts, { id: 'station:Main Street', groups: [] }))).toEqual(['Elevator']);
    expect(sections(alerts).map((s) => [s.name, titles(s.alerts)])).toEqual([
      ['Trains, SeaBus and stations', ['SkyTrain', 'Elevator']], ['Bus routes', ['Route']], ['Bus stops', ['One stop']],
    ]);
  });
});
