import { describe, expect, it } from 'vitest';
import { compass, fly, look, MAX_ALTITUDE, MIN_ALTITUDE, takeOff } from '../src/fly.ts';

const start = takeOff({ lon: -123.1, lat: 49.27, zoom: 15, pitch: 0, bearing: 0 });
const run = (controls: Parameters<typeof fly>[1], seconds: number) => {
  let f = start;
  for (let t = 0; t < seconds * 60; t++) f = fly(f, controls, 1000 / 60);
  return f;
};

describe('flying', () => {
  it('moves the way it faces, and turns', () => {
    const ahead = run({ forward: 1, turn: 0, climb: 0 }, 3);
    expect(ahead.lat).toBeGreaterThan(start.lat);
    expect(ahead.lon).toBeCloseTo(start.lon, 6);
    expect(run({ forward: 0, turn: 1, climb: 0 }, 1).heading).toBeGreaterThan(30);
  });
  it('stays put with the stick released', () => {
    expect(run({ forward: 0, turn: 0, climb: 0 }, 5)).toEqual(start);
  });
  it('stays within height limits and the map', () => {
    expect(run({ forward: 0, turn: 0, climb: 1 }, 20).altitude).toBe(MAX_ALTITUDE);
    expect(run({ forward: 0, turn: 0, climb: -1 }, 20).altitude).toBe(MIN_ALTITUDE);
    expect(run({ forward: 1, turn: 0, climb: 1 }, 120).lat).toBeLessThanOrEqual(49.6);
    expect(look(start, 0, 9999).pitch).toBe(80);
  });
  it('names directions', () => {
    expect([0, 44, 180, 350].map(compass)).toEqual(['north', 'north-east', 'south', 'north']);
  });
});
