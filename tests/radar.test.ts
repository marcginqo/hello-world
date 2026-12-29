import { expect, it } from 'vitest';
import { radarPictureUrl, radarTimes } from '../server/radar.ts';

const T = Date.parse('2026-12-29T06:00Z') / 1000;
const answer = (range: string) => `<Layer><Dimension name="time" units="ISO8601" default="2026-12-29T06:00:00Z" nearestValue="0">${range}</Dimension></Layer>`;

it('lists the pictures of the past hour, oldest first', () => {
  const times = radarTimes(answer('2026-12-29T03:00:00Z/2026-12-29T06:00:00Z/PT6M'));
  expect([times.length, times[0], times.at(-1)]).toEqual([11, T - 3600, T]);
  expect(radarTimes(answer('2026-12-29T05:54:00Z/2026-12-29T06:00:00Z/PT6M'))).toEqual([T - 360, T]);
});
it('refuses answers without times', () => {
  expect(() => radarTimes('<ServiceExceptionReport/>')).toThrow();
  expect(() => radarTimes(answer('2026-12-29T03:00:00Z'))).toThrow();
});
it('asks for one exact moment', () => {
  const url = new URL(radarPictureUrl(T));
  expect(url.searchParams.get('time')).toBe('2026-12-29T06:00:00Z');
  const [west, south, east, north] = url.searchParams.get('bbox')!.split(',').map(Number) as [number, number, number, number];
  // Pixels must be square, or the rain ends up in the wrong place.
  expect((east - west) / (north - south)).toBeCloseTo(Number(url.searchParams.get('width')) / Number(url.searchParams.get('height')), 2);
});
