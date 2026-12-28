import type { BusSystem } from '../shared/types.ts';

export const SYSTEM_NAMES: Record<BusSystem, string> = {
  translink: 'TransLink',
  bctransit: 'BC Transit',
};

export const SYSTEM_AREAS: Record<BusSystem, string> = {
  translink: 'Metro Vancouver',
  bctransit: 'Fraser Valley',
};

export const SYSTEM_COLORS: Record<BusSystem, string> = {
  translink: '#ffb27a',
  bctransit: '#5fdc8c',
};

/** The official line colours are made for white maps; these stay visible at night. */
const NIGHT: Record<string, string> = {
  '#0033a0': '#5b8cff',
  '#007c9f': '#2fc4e8',
  '#ffcd00': '#ffdc3d',
  '#87189d': '#d07bea',
};

export const lineColor = (official: string) => NIGHT[official.toLowerCase()] ?? official;
