import { describe, expect, it } from 'vitest';
import { busKind, textOn } from '../src/systems.ts';

describe('bus colours', () => {
  it('follow the kind of service on the transit map', () => {
    const kinds = ['R4', 'N19', '99', '9', '199', ''].map((route) => busKind({ system: 'translink', route }));
    expect(kinds).toEqual(['rapid', 'night', 'bline', 'regular', 'regular', 'regular']);
    expect(busKind({ system: 'bctransit', route: '99' })).toBe('fraser');
  });
  it('get readable text', () => {
    expect(['#426e94', '#009f49', '#f78e1e', '#fcfacf'].map(textOn)).toEqual(['#ffffff', '#ffffff', '#101728', '#101728']);
  });
});
