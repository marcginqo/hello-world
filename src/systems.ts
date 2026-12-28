import type { BusSystem } from '../shared/types.ts';
import type { Theme } from './theme.ts';

export const SYSTEM_NAMES: Record<BusSystem, string> = {
  translink: 'TransLink',
  bctransit: 'BC Transit',
};

export const SYSTEM_AREAS: Record<BusSystem, string> = {
  translink: 'Metro Vancouver',
  bctransit: 'Fraser Valley',
};

const BUS_COLORS: Record<Theme, Record<BusSystem, string>> = {
  night: { translink: '#ffb27a', bctransit: '#5fdc8c' },
  day: { translink: '#c2410c', bctransit: '#15803d' },
};

export const busColor = (system: BusSystem, theme: Theme) => BUS_COLORS[theme][system];

/** Stand-ins for official line colours that are hard to see on a dark or a pale map. */
const LINE_COLORS: Record<Theme, Record<string, string>> = {
  night: { '#0033a0': '#5b8cff', '#007c9f': '#2fc4e8', '#ffcd00': '#ffdc3d', '#87189d': '#d07bea' },
  day: { '#ffcd00': '#e0a800' },
};

export const lineColor = (official: string | undefined, theme: Theme) =>
  official ? (LINE_COLORS[theme][official.toLowerCase()] ?? official) : '#8a8f99';

/** Dark or white text, whichever reads best on a colour. */
export function textOn(color: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => (parseInt(color.slice(i, i + 2), 16) / 255) ** 2.2) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.2 ? '#101728' : '#ffffff';
}
