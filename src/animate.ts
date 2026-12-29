import type { Path } from '../shared/types.ts';

export interface Moving {
  id: string;
  lon: number;
  lat: number;
  path: Path;
}

export interface Placed<T> {
  item: T;
  lon: number;
  lat: number;
  /** Direction of travel along the path, or null when standing still. */
  heading: number | null;
  /** Position within the path, and how far the drawn spot is off it while a correction fades. */
  seconds: number;
  shiftLon: number;
  shiftLat: number;
}

const METRES_PER_DEGREE = 111_320;
const eastScale = (lat: number) => Math.cos((lat * Math.PI) / 180);

export function headingBetween(lon0: number, lat0: number, lon1: number, lat1: number): number | null {
  const east = (lon1 - lon0) * eastScale(lat0);
  const north = lat1 - lat0;
  return east || north ? ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360 : null;
}

/** Start of the path segment in play. */
function segment(path: Path, seconds: number): number {
  let i = 0;
  while (i + 6 < path.length && path[i + 3]! <= seconds) i += 3;
  return i;
}

/** Position on a path after some seconds. Before the start or past the end, it waits there. */
export function along({ path, lon, lat }: Omit<Moving, 'id'>, seconds: number) {
  if (path.length < 3) return { lon, lat, heading: null, metresPerSecond: 0 };
  const i = segment(path, seconds);
  if (i + 3 >= path.length) return { lon: path[i + 1]!, lat: path[i + 2]!, heading: null, metresPerSecond: 0 };
  const [t0, lon0, lat0, t1, lon1, lat1] = path.slice(i, i + 6) as [number, number, number, number, number, number];
  const f = t1 > t0 ? Math.min(1, Math.max(0, (seconds - t0) / (t1 - t0))) : 1;
  const metres = Math.hypot((lon1 - lon0) * eastScale(lat0), lat1 - lat0) * METRES_PER_DEGREE;
  return {
    lon: lon0 + (lon1 - lon0) * f,
    lat: lat0 + (lat1 - lat0) * f,
    heading: headingBetween(lon0, lat0, lon1, lat1),
    metresPerSecond: seconds >= t0 && seconds < t1 ? metres / (t1 - t0) : 0,
  };
}

/**
 * Points at given distances behind a vehicle, following the route it came
 * along. `metres` must rise. Runs on straight where the path has no more.
 */
export function trailing(path: Path, seconds: number, metres: number[], fallbackHeading: number) {
  const start = along({ path, lon: 0, lat: 0 }, seconds);
  let { lon, lat } = start;
  const k = eastScale(lat);
  let travelled = 0;
  let i = segment(path, seconds);
  let heading = start.heading ?? fallbackHeading;
  return metres.map((target) => {
    while (i >= 0) {
      const step = Math.hypot((path[i + 1]! - lon) * k, path[i + 2]! - lat) * METRES_PER_DEGREE;
      if (step > 0.01) heading = headingBetween(path[i + 1]!, path[i + 2]!, lon, lat) ?? heading;
      if (travelled + step >= target) break;
      travelled += step;
      lon = path[i + 1]!;
      lat = path[i + 2]!;
      i -= 3;
    }
    const left = target - travelled;
    travelled = target;
    lon -= (Math.sin((heading * Math.PI) / 180) * left) / METRES_PER_DEGREE / k;
    lat -= (Math.cos((heading * Math.PI) / 180) * left) / METRES_PER_DEGREE;
    return { lon, lat };
  });
}

/** A correction longer than this (about 3 km) is a new assignment, not movement. */
const MAX_GLIDE_DEGREES = 0.03;

/**
 * Plays vehicles along their paths. When new data disagrees with what is on
 * screen, the difference fades out over a few seconds instead of jumping.
 */
export class Fleet<T extends Moving> {
  private items: T[] = [];
  private byId = new Map<string, T>();
  private corrections = new Map<string, { lon: number; lat: number }>();
  private receivedAt = 0;
  private glideMs = 0;

  /** `now` is a millisecond clock; paths count from the moment of this call. */
  update(items: T[], now: number, glideMs: number) {
    const corrections = new Map<string, { lon: number; lat: number }>();
    for (const item of items) {
      const old = this.find(item.id, now);
      if (!old) continue;
      const next = along(item, 0);
      const lon = old.lon - next.lon;
      const lat = old.lat - next.lat;
      if (Math.abs(lon) + Math.abs(lat) < MAX_GLIDE_DEGREES) corrections.set(item.id, { lon, lat });
    }
    this.items = items;
    this.byId = new Map(items.map((item) => [item.id, item]));
    this.corrections = corrections;
    this.receivedAt = now;
    this.glideMs = glideMs;
  }

  gliding(now: number) {
    return now < this.receivedAt + this.glideMs;
  }

  find(id: string, now: number): Placed<T> | undefined {
    const item = this.byId.get(id);
    return item && this.place(item, now);
  }

  at(now: number): Placed<T>[] {
    return this.items.map((item) => this.place(item, now));
  }

  private place(item: T, now: number): Placed<T> {
    const elapsed = now - this.receivedAt;
    const left = this.glideMs ? Math.max(0, 1 - elapsed / this.glideMs) : 0;
    const fade = left * left * (3 - 2 * left);
    const seconds = elapsed / 1000;
    const p = along(item, seconds);
    const c = fade > 0 ? this.corrections.get(item.id) : undefined;
    const shiftLon = (c?.lon ?? 0) * fade;
    const shiftLat = (c?.lat ?? 0) * fade;
    return { item, seconds, shiftLon, shiftLat, lon: p.lon + shiftLon, lat: p.lat + shiftLat, heading: p.heading };
  }
}
