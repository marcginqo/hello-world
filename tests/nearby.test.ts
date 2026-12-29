import { describe, expect, it } from 'vitest';
import { stopsNear } from '../server/near.ts';
import { StopTimes } from '../server/static.ts';
import type { StopResponse } from '../shared/types.ts';
import { distanceText, nearestFirst, rounded, usefulStops } from '../src/nearby.ts';

const here = { lon: -123.10049, lat: 49.27351 };
const north = (id: string, metres: number) => ({ id, lon: here.lon, lat: here.lat + metres / 111_320 });

describe('stops near me', () => {
  it('come nearest first and not from far away', () => {
    const stops = [north('c', 900), north('far', 4000), north('a', 50), north('b', 200)];
    expect(stopsNear(stops, here).map((s) => s.id)).toEqual(['a', 'b', 'c']);
    expect(nearestFirst(stops, here)[0]!.id).toBe('a');
  });
  it('share only a rounded position', () => {
    expect(rounded(here)).toEqual({ lon: '-123.100', lat: '49.274' });
  });
  it('are left out if a closer stop has the same routes', () => {
    const stop = (id: string, ...headsigns: string[]) =>
      ({ id, groups: headsigns.map((headsign) => ({ system: 'translink', route: '9', lineId: null, headsign, arrivals: [] })) }) as unknown as StopResponse;
    const stops = [stop('a', 'East'), stop('b', 'East'), stop('empty'), stop('c', 'East', 'West'), stop('d', 'North')];
    expect(usefulStops(stops, 2).map((s) => s.id)).toEqual(['a', 'c']);
  });
  it('have readable distances', () => {
    expect([3, 184, 1240].map(distanceText)).toEqual(['10 m', '180 m', '1.2 km']);
  });
});

it('finds all calls at a stop, also after more were added', () => {
  const times = new StopTimes();
  for (let i = 0; i < 10; i++) times.push(i * 10, 0, 1, i % 3 ? 'x' : 'y');
  expect(times.at('y')).toEqual([0, 3, 6, 9].map((row) => ({ row, time: row * 10 })));
  times.push(500, 0, 1, 'y');
  expect(times.at('y').at(-1)).toEqual({ row: 10, time: 500 });
  expect(times.at('z')).toEqual([]);
});
