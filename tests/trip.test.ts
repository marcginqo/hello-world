import { describe, expect, it } from 'vitest';
import { StopTimes } from '../server/static.ts';
import type { Bus, Train } from '../shared/types.ts';
import { nextStopIndex, untilText } from '../src/describe.ts';

const stops = ['A', 'B', 'C'].map((name, i) => ({ name, lon: 0, lat: 0, time: 1000 + i * 100 }));
const bus = (delay: number | null, nextStop: string | null = null) => ({ delay, nextStop }) as Bus;

describe('next stop', () => {
  it('counts the delay in', () => {
    expect(nextStopIndex(stops, bus(0), 1050)).toBe(1);
    expect(nextStopIndex(stops, bus(120), 1150)).toBe(1);
    expect(nextStopIndex(stops, bus(-60), 1050)).toBe(2);
    expect(nextStopIndex(stops, {} as Train, 1150)).toBe(2);
  });
  it('is unknown after the last stop, and follows the feed when off route', () => {
    expect(nextStopIndex(stops, bus(0), 1300)).toBe(-1);
    expect(nextStopIndex(stops, bus(null, 'C'), 1050)).toBe(2);
    expect(nextStopIndex(stops, bus(null), 1050)).toBe(-1);
  });
  it('reads naturally', () => {
    expect([10, 100, 600].map(untilText)).toEqual(['now', 'in 2 min', 'in 10 min']);
  });
});

it('keeps the stops of each trip, also after growing', () => {
  const all = new StopTimes();
  for (let i = 0; i < 70_000; i++) all.push(i, i, i % 100, `s${i % 7}`);
  expect(all.stopsOf({ headsign: '', shapeId: '', first: 69_998, count: 2 })).toEqual([
    { stopId: `s${69_998 % 7}`, distance: 69_998 }, { stopId: `s${69_999 % 7}`, distance: 69_999 },
  ]);
});
