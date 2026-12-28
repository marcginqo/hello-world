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
  translink: '#4a5568',
  bctransit: '#1f7a45',
};
