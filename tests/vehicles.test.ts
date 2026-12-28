import { describe, expect, it } from 'vitest';
import { BUS_SIZE, orient } from '../src/vehicles.ts';

describe('vehicle pictures', () => {
  it('points along the heading without turning upside down', () => {
    expect(orient(90)).toEqual({ side: 'right', rotate: 0 });
    expect(orient(270)).toEqual({ side: 'left', rotate: 0 });
    for (let heading = 0; heading < 360; heading++) {
      expect(Math.abs(orient(heading).rotate)).toBeLessThanOrEqual(90);
    }
  });
  it('only grows as the map zooms in', () => {
    const stops = BUS_SIZE.slice(3) as number[];
    for (let i = 2; i < stops.length; i += 2) {
      expect(stops[i]!).toBeGreaterThan(stops[i - 2]!);
      expect(stops[i + 1]!).toBeGreaterThan(stops[i - 1]!);
    }
  });
});
