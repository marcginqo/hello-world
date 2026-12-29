import { metresBetween } from './motion.ts';
import type { StaticData } from './static.ts';

export interface PlacedStop {
  id: string;
  lon: number;
  lat: number;
}

const MAX_METRES = 3000;
const MAX_STOPS = 40;

/** Stops where a bus calls. Train platforms are left out, as stations stand in for them. */
export function servedStops(data: StaticData, system: string, platforms?: ReadonlySet<string>): PlacedStop[] {
  return [...data.stops]
    .filter(([id]) => data.stopTimes.has(id) && !platforms?.has(id))
    .map(([id, { lon, lat }]) => ({ id: `${system}:${id}`, lon, lat }));
}

export function stopsNear(stops: PlacedStop[], at: { lon: number; lat: number }): PlacedStop[] {
  return stops
    .map((stop) => ({ stop, metres: metresBetween(at.lon, at.lat, stop.lon, stop.lat) }))
    .filter(({ metres }) => metres <= MAX_METRES)
    .sort((a, b) => a.metres - b.metres)
    .slice(0, MAX_STOPS)
    .map(({ stop }) => stop);
}
