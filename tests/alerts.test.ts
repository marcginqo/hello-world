import GtfsRealtime from 'gtfs-realtime-bindings';
import { describe, expect, it } from 'vitest';
import { currentAlerts, decodeAlerts } from '../server/alerts.ts';
import type { StaticData } from '../server/static.ts';
import type { Bus, Train } from '../shared/types.ts';
import { alertsForStop, alertsForVehicle, sections } from '../src/alerts.ts';

const NOW = 1_800_000_000;
const route = (id: string, shortName: string, type: number) => [id, { id, shortName, longName: '', color: '', type }] as const;
const data = {
  routes: new Map([route('r99', '99', 3), route('r8', '8', 3), route('expo', '', 1), route('wce', '', 2)]), trips: new Map(), stops: new Map(),
} as unknown as StaticData;

const { FeedMessage } = GtfsRealtime.transit_realtime;
const read = (...alerts: object[]) => {
  const entity = alerts.map((alert, i) => ({ id: `${i}`, alert }));
  // Through real bytes, as the decoder treats missing fields differently.
  const bytes = FeedMessage.encode(FeedMessage.fromObject({ header: { gtfsRealtimeVersion: '2.0' }, entity })).finish();
  return currentAlerts(decodeAlerts(bytes), 'translink', data, NOW, (id) => (id === 'platform' ? 'Main Street' : null));
};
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
    expect(alerts.map((a) => [a.title, a.effect, a.until])).toEqual([
      ['Closed', 'No service', NOW + 60], ['Moved', 'Stop moved', null], ['Forever', null, null],
    ]);
  });
  it('join messages sent once per route and read as plain text', () => {
    const message = { headerText: words('Detour'), descriptionText: words('<p>Via 1st &amp; Main</p><p>Until&nbsp;Monday</p>') };
    const alerts = read({ ...message, informedEntity: [{ routeId: 'r99' }] }, { ...message, informedEntity: [{ routeId: 'r8' }, { routeId: 'gone' }] });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.detail).toBe('Via 1st & Main\nUntil Monday');
    expect(alerts[0]!.routes.map((r) => r.route)).toEqual(['8', '99']);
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
      ['Trains and stations', ['SkyTrain', 'Elevator']], ['Bus routes', ['Route']], ['Bus stops', ['One stop']],
    ]);
  });
});
