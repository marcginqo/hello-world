import { describe, expect, it } from 'vitest';
import { parseDriveBc, parseVancouver } from '../server/closures.ts';

const NOW = Date.parse('2026-12-28T22:00Z') / 1000;
const event = (description = 'Closed.', extra: object = {}, state = 'CLOSED') => ({
  id: 'e', event_type: 'CONSTRUCTION', severity: 'MINOR', description,
  schedule: { intervals: ['2026-10-30T07:00/2026-12-31T07:00'] },
  geography: { type: 'LineString', coordinates: [[-122.5, 49.1], [-122.4, 49.1], [-122.3, 49.1]] },
  roads: [{ name: 'Highway 1', state, direction: 'E' }], ...extra,
});

describe('road closures', () => {
  it('keeps closures, major delays and incidents, and drops small works', () => {
    expect(parseDriveBc([event()], NOW)[0]).toMatchObject({ kind: 'closed', title: 'Highway 1 eastbound', lon: -122.4 });
    const open = (extra: object) => parseDriveBc([event('', extra, 'ALL_LANES_OPEN')], NOW)[0];
    expect(open({ severity: 'MAJOR' })).toMatchObject({ kind: 'limited', status: 'Major delays' });
    expect(open({ event_type: 'INCIDENT' })).toMatchObject({ kind: 'limited', status: 'Incident' });
    expect(open({})).toBeUndefined();
  });
  it('does not call a road closed when traffic still gets through', () => {
    const night = 'Bridge works. From 10:00 PM to 6:00 AM PDT the next day, Monday to Thursday. Bridge closed.';
    expect(parseDriveBc([event(night)], NOW)[0]).toMatchObject({ kind: 'limited', status: 'Closed at certain times' });
    const shifted = 'Closed. Eastbound traffic will be shifted to south of the median.';
    expect(parseDriveBc([event(shifted)], NOW)[0]).toMatchObject({ kind: 'limited' });
  });
  it('keeps notes written after the update time', () => {
    const text = 'Bridge closed. Last update: December 21st, 2026 at 10:52am PCT. No closures through January 3rd 2027.\nOpen by day.';
    expect(parseDriveBc([event(text)], NOW)[0]!.detail).toBe('Bridge closed. No closures through January 3rd 2027. Open by day.');
  });
  it('drops what is over or has not begun', () => {
    for (const interval of ['2026-10-30T07:00/2026-12-01T07:00', '2027-01-30T07:00/']) {
      expect(parseDriveBc([event('', { schedule: { intervals: [interval] } })], NOW)).toEqual([]);
    }
  });
});

describe('City of Vancouver closures', () => {
  // An L-shaped street, whose middle lies outside the shape.
  const bend: [number, number][] = [[0, 0], [10, 0], [10, 1], [1, 1], [1, 10], [0, 10], [0, 0]];
  const city = (properties: object = {}) => ({
    geometry: { type: 'Polygon' as const, coordinates: [bend] },
    properties: {
      objectid: 1, title: 'Main St works', locationdescription: 'Main St', scheduledescription: 'Dec 1 - Dec 31', scheduleserialized: null,
      trafficimpact: 'Full Closure', schedulestartdate: (NOW - 9e4) * 1000, scheduleenddate: (NOW + 9e4) * 1000, ...properties,
    },
  });
  const first = (properties: object) => parseVancouver([city(properties)], NOW)[0];
  const rule = (extra: object) => ({ scheduleserialized: JSON.stringify({ RecurringSchedules: [{ Days: [1, 2, 3, 4, 5, 6, 7], ...extra }] }) });

  it('tells closed streets from partly closed ones', () => {
    expect(first({})).toMatchObject({ kind: 'closed', status: 'Closed', detail: 'Main St\nDec 1 - Dec 31' });
    expect(first(rule({ DailyStartTime: '00:00:00', DailyEndTime: '23:59:00' }))).toMatchObject({ kind: 'closed' });
    expect(first(rule({ DailyStartTime: '07:00:00', DailyEndTime: '17:00:00' }))).toMatchObject({ kind: 'limited' });
    expect(first(rule({ Days: [1, 2, 3, 4, 5] }))).toMatchObject({ kind: 'limited', status: 'Closed at certain times' });
    expect(first({ trafficimpact: 'Reduced Lanes' })).toMatchObject({ kind: 'limited', status: 'Fewer lanes' });
  });
  it('drops what is over', () => {
    expect(first({ scheduleenddate: (NOW - 60) * 1000 })).toBeUndefined();
  });
  it('makes staff titles readable', () => {
    expect(first({ title: '[24/7 CLOSURE] Telus - Utility work' })!.title).toBe('Telus - Utility work');
    expect(first({ title: 'TO-2026-05819 -NO signage request: Piping' })!.title).toBe('Piping');
    expect(first({ title: 'Temporary Occupancy Permit' })!.title).toBe('Street work under permit');
  });
  it('puts the sign on the street, also around a bend', () => {
    const { lon, lat } = first({})!;
    expect(lon < 1 || lat < 1).toBe(true);
  });
});
