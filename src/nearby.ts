import type { StopResponse } from '../shared/types.ts';

export interface Position {
  lon: number;
  lat: number;
}

export function metresApart(a: Position, b: Position): number {
  const x = (b.lon - a.lon) * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(x, b.lat - a.lat) * 111_320;
}

export const distanceText = (metres: number) =>
  metres < 950 ? `${Math.max(10, Math.round(metres / 10) * 10)} m` : `${(metres / 1000).toFixed(1)} km`;

/** About 100 metres: all the server gets to know. */
export const rounded = ({ lon, lat }: Position) => ({ lon: lon.toFixed(3), lat: lat.toFixed(3) });

export const nearestFirst = <T extends Position>(stops: T[], at: Position): T[] =>
  [...stops].sort((a, b) => metresApart(at, a) - metresApart(at, b));

/** Of stops sorted by distance, those with a route or direction no closer stop has. */
export function usefulStops(stops: StopResponse[], most: number): StopResponse[] {
  const seen = new Set<string>();
  return stops.filter(({ groups }) => {
    const fresh = groups.map((g) => `${g.system}|${g.route}|${g.lineId}|${g.headsign}`).filter((key) => !seen.has(key));
    fresh.forEach((key) => seen.add(key));
    return fresh.length > 0;
  }).slice(0, most);
}
