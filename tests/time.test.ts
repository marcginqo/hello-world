import { describe, expect, it } from 'vitest';
import { formatPacificTime, pacificOffsetSeconds, serviceDate, serviceDayStart } from '../shared/time.ts';

const at = (iso: string) => Date.parse(iso) / 1000;

describe('Pacific time', () => {
  it('uses UTC-8 in winters before the change and UTC-7 after it', () => {
    expect(pacificOffsetSeconds(at('2026-01-15T12:00Z'))).toBe(-8 * 3600);
    expect(pacificOffsetSeconds(at('2026-07-15T12:00Z'))).toBe(-7 * 3600);
    expect(pacificOffsetSeconds(at('2026-12-28T12:00Z'))).toBe(-7 * 3600);
  });
  it('finds the service day and its start', () => {
    expect(serviceDate(at('2026-12-28T06:59Z'))).toBe('20261227');
    expect(serviceDate(at('2026-12-28T07:00Z'))).toBe('20261228');
    expect(serviceDate(at('2027-01-01T08:00Z'), -1)).toBe('20261231');
    expect(serviceDayStart('20261228')).toBe(at('2026-12-28T07:00Z'));
  });
  it('formats local time', () => {
    expect(formatPacificTime(at('2026-12-28T22:50Z'))).toMatch(/^3:50/);
  });
});
