import type { Bus, BusSystem } from '../shared/types.ts';
import type { Theme } from './theme.ts';

export const SYSTEM_NAMES: Record<BusSystem, string> = {
  translink: 'TransLink',
  bctransit: 'BC Transit',
};

export const SYSTEM_AREAS: Record<BusSystem, string> = {
  translink: 'Metro Vancouver',
  bctransit: 'Fraser Valley',
};

/** TransLink's transit map colours buses by the kind of service, not by route. */
export type BusKind = 'regular' | 'rapid' | 'bline' | 'night' | 'fraser';

export const BUS_KINDS: Record<BusKind, string> = {
  regular: 'Regular', rapid: 'RapidBus', bline: '99 B-Line', night: 'NightBus', fraser: 'Fraser Valley',
};

export function busKind({ system, route }: Pick<Bus, 'system' | 'route'>): BusKind {
  if (system === 'bctransit') return 'fraser';
  if (/^R\d/.test(route)) return 'rapid';
  if (/^N\d/.test(route)) return 'night';
  return route === '99' ? 'bline' : 'regular';
}

/**
 * By day the exact colours of the Metro Vancouver Transit Map of January 2027.
 * At night brighter versions; its NightBus inset is pale yellow on dark too.
 */
const BUS_COLORS: Record<Theme, Record<BusKind, string>> = {
  day: { regular: '#426e94', rapid: '#009f49', bline: '#f78e1e', night: '#045079', fraser: '#b8264a' },
  night: { regular: '#8fb4de', rapid: '#2fd17a', bline: '#ffa040', night: '#fcfacf', fraser: '#ff8fa8' },
};

export const busColor = (kind: BusKind, theme: Theme) => BUS_COLORS[theme][kind];

/** From the timetable's line colours to those on the transit map; yellow a little darker, to show on a pale map. */
const LINE_COLORS: Record<Theme, Record<string, string>> = {
  day: { '#0033a0': '#005eab', '#007c9f': '#009ac7', '#ffcd00': '#f0bf00', '#87189d': '#78288c', '#746661': '#746661' },
  night: { '#0033a0': '#5b8cff', '#007c9f': '#2fc4e8', '#ffcd00': '#ffdc3d', '#87189d': '#d07bea', '#746661': '#c9b8b0' },
};

export const lineColor = (official: string | undefined, theme: Theme) =>
  official ? (LINE_COLORS[theme][official.toLowerCase()] ?? official) : '#8a8f99';

/** Dark or white text, whichever reads best on a colour. */
export function textOn(color: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => (parseInt(color.slice(i, i + 2), 16) / 255) ** 2.2) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? '#101728' : '#ffffff';
}
