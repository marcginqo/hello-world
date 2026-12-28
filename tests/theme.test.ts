import { describe, expect, it } from 'vitest';
import { nextChange, themeAt } from '../src/theme.ts';

const minutesOff = (from: string, expected: string) =>
  Math.abs(nextChange(Date.parse(from)) - Date.parse(expected)) / 60_000;

describe('following the sun', () => {
  // Published Vancouver times, in UTC.
  it('finds sunrise and sunset in winter and summer', () => {
    expect(minutesOff('2026-12-21T12:00Z', '2026-12-21T16:05Z')).toBeLessThan(5);
    expect(minutesOff('2026-12-21T20:00Z', '2026-12-22T00:16Z')).toBeLessThan(5);
    expect(minutesOff('2026-06-21T10:00Z', '2026-06-21T12:06Z')).toBeLessThan(5);
    expect(minutesOff('2026-06-21T20:00Z', '2026-06-22T04:21Z')).toBeLessThan(5);
  });
  it('is day in Vancouver while it is night in the Netherlands', () => {
    expect(themeAt(Date.parse('2026-12-28T21:00Z'))).toBe('day');
    expect(themeAt(Date.parse('2026-12-28T09:00Z'))).toBe('night');
  });
});
