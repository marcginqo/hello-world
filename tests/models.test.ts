import { describe, expect, it } from 'vitest';
import { along, headingBetween, trailing } from '../src/animate.ts';
import { mix, turn } from '../src/camera.ts';
import { delayText } from '../src/describe.ts';
import { buildModel, LENGTHS, STRIDE } from '../src/models.ts';

describe('3D vehicles', () => {
  it('builds models of the right length, on the ground', () => {
    for (const kind of ['bus', 'skytrain', 'locomotive', 'coach', 'seabus'] as const) {
      const { solid } = buildModel(kind, [1, 0, 0], { front: true, back: true }, 'day');
      expect(solid.length % STRIDE).toBe(0);
      const at = (axis: number) => Array.from({ length: solid.length / STRIDE }, (_, i) => solid[i * STRIDE + axis]!);
      expect(Math.max(...at(0)) - Math.min(...at(0))).toBeCloseTo(LENGTHS[kind], 0);
      expect(Math.min(...at(2))).toBeGreaterThanOrEqual(0);
    }
  });
  it('bends the rear of a train around the corner it came from', () => {
    // North along one street, then east. The front is 50 m past the corner.
    const m = 1 / 111_320;
    const k = Math.cos((49 * Math.PI) / 180);
    const path = [-20, -123, 49 - 100 * m, -10, -123, 49, 0, -123 + (50 * m) / k, 49];
    const [near, far] = trailing(path, 0, [20, 80], 0) as [{ lon: number; lat: number }, { lon: number; lat: number }];
    expect(near.lat).toBeCloseTo(49, 6);
    expect((near.lon + 123) * k * 111_320).toBeCloseTo(30, 1);
    expect(far.lon).toBeCloseTo(-123, 6);
    expect((49 - far.lat) * 111_320).toBeCloseTo(30, 1);
  });
  it('runs on straight when there is no track behind', () => {
    const [p] = trailing([0, -123, 49], 5, [10], 90) as [{ lon: number; lat: number }];
    expect(headingBetween(p.lon, p.lat, -123, 49)).toBeCloseTo(90, 3);
  });
});

it('stands still until its path begins', () => {
  const boat = { lon: -123, lat: 49, path: [100, -123, 49, 110, -123, 49.001] };
  expect([50, 105, 120].map((t) => Math.round(along(boat, t).metresPerSecond))).toEqual([0, 11, 0]);
});

describe('delays', () => {
  it('puts them in words, and leaves out unlikely ones', () => {
    expect([20, 130, -70, null, 6000].map(delayText)).toEqual(['On time', '2 min late', '1 min early', null, null]);
  });
});

describe('camera', () => {
  it('turns the short way round', () => {
    expect(turn(350, 10)).toBe(20);
    expect(turn(10, 350)).toBe(-20);
    const base = { lon: 0, lat: 0, zoom: 1, pitch: 0 };
    expect(mix({ ...base, bearing: 350 }, { ...base, bearing: 10 }, 0.5).bearing).toBe(360);
  });
});
