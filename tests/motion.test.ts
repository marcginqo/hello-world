import { describe, expect, it } from 'vitest';
import { pathBetween, pathWithTail, project, smoothSchedule, type Shape } from '../server/motion.ts';
import { predict, type TrackedBus } from '../server/realtime.ts';
import { along, Fleet } from '../src/animate.ts';

// East for 10 units, then north for 10.
const shape: Shape = { lons: [-123, -122.99, -122.99], lats: [49, 49, 49.01], distances: [0, 10, 20] };
const schedule = { times: [1000, 1100, 1200], distances: [0, 10, 20] };

describe('paths', () => {
  it('follows the corner instead of cutting across it', () => {
    const path = pathBetween(shape, schedule, 1050, 1150);
    expect(path).toEqual([0, -122.995, 49, 50, -122.99, 49, 100, -122.99, 49.005]);
  });
  it('adds the stretch behind, and a wait before moving on', () => {
    expect(pathWithTail(shape, schedule, 1100, 1150, 50)).toEqual([-50, -122.995, 49, 0, -122.99, 49, 50, -122.99, 49.005]);
    expect(pathWithTail(shape, schedule, 1100, 1150, 50, 10).filter((_, i) => i % 3 === 0)).toEqual([-50, 0, 10, 60]);
  });
  it('spreads out stops that share a rounded time', () => {
    expect(smoothSchedule([0, 60, 60, 120], [0, 5, 7, 9])).toEqual({ times: [0, 60, 120], distances: [0, 5, 9] });
    expect(smoothSchedule([0, 60, 60], [0, 5, 7])).toEqual({ times: [0, 60, 90], distances: [0, 5, 7] });
  });
  it('finds a bus near its route, within the given stretch', () => {
    const spot = project(shape, -122.9901, 49.005, 0, Infinity);
    expect(spot.distance).toBeCloseTo(15, 5);
    expect(spot.metresOff).toBeLessThan(10);
  });
});

describe('predicting buses', () => {
  const NOW = 1_798_484_000;
  const bus = (extra: Partial<TrackedBus['placement'] & object> = {}): TrackedBus => ({
    id: 'b', system: 'translink', tripId: 't', route: '1', routeName: '', headsign: '', lat: 49, lon: -122.995,
    bearing: null, speedKmh: null, nextStop: null, occupancy: null, reportedAt: NOW - 50,
    placement: { shape, schedule, scheduleTime: 1050, dayStart: 0, movesFrom: NOW - 50, delay: 0, ...extra },
  });
  it('moves on from the report by the time since', () => {
    const { path } = predict(bus(), NOW);
    expect(path.slice(0, 6)).toEqual([-6, -122.9906, 49, 0, -122.99, 49]);
    expect(path.at(-3)).toBe(45);
  });
  it('holds a bus that has not departed', () => {
    const { path } = predict(bus({ scheduleTime: 1000, movesFrom: NOW + 20 }), NOW);
    expect(path.slice(0, 3)).toEqual([20, -123, 49]);
    expect(path.at(-3)).toBe(45);
  });
  it('gives up on old reports', () => {
    expect(predict({ ...bus(), reportedAt: NOW - 300 }, NOW).path).toEqual([]);
  });
});

describe('playback', () => {
  const path = [0, -123, 49, 10, -122.99, 49];
  const item = { id: 'a', lon: -123, lat: 49, path };
  it('interpolates, reports heading and stops at the end', () => {
    expect(along(item, 5).lon).toBeCloseTo(-122.995, 6);
    expect(along(item, 5).heading).toBeCloseTo(90, 5);
    expect(along(item, 99).lon).toBe(-122.99);
    expect(along({ ...item, path: [] }, 5)).toEqual({ lon: -123, lat: 49, heading: null, metresPerSecond: 0 });
  });
  it('eases into corrections without jumping', () => {
    const fleet = new Fleet<typeof item>();
    fleet.update([item], 0, 3000);
    fleet.update([{ ...item, path: [0, -123, 49, 10, -123, 49] }], 5000, 3000);
    expect(fleet.at(5000)[0]!.lon).toBeCloseTo(-122.995, 6);
    expect(fleet.at(8000)[0]!.lon).toBe(-123);
  });
});
