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
}

/** Position on a path after some seconds. Before the start or past the end, it waits there. */
export function along({ path, lon, lat }: Omit<Moving, 'id'>, seconds: number) {
  if (path.length < 3) return { lon, lat, heading: null };
  let i = 0;
  while (i + 6 < path.length && path[i + 3]! <= seconds) i += 3;
  if (i + 3 >= path.length) return { lon: path[i + 1]!, lat: path[i + 2]!, heading: null };
  const [t0, lon0, lat0, t1, lon1, lat1] = path.slice(i, i + 6) as [number, number, number, number, number, number];
  const f = t1 > t0 ? Math.min(1, Math.max(0, (seconds - t0) / (t1 - t0))) : 1;
  const east = (lon1 - lon0) * Math.cos((lat0 * Math.PI) / 180);
  const north = lat1 - lat0;
  return {
    lon: lon0 + (lon1 - lon0) * f,
    lat: lat0 + north * f,
    heading: east || north ? ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360 : null,
  };
}

/** A correction longer than this (about 3 km) is a new assignment, not movement. */
const MAX_GLIDE_DEGREES = 0.03;

/**
 * Plays vehicles along their paths. When new data disagrees with what is on
 * screen, the difference fades out over a few seconds instead of jumping.
 */
export class Fleet<T extends Moving> {
  private items: T[] = [];
  private corrections = new Map<string, { lon: number; lat: number }>();
  private receivedAt = 0;
  private glideMs = 0;

  /** `now` is a millisecond clock; paths count from the moment of this call. */
  update(items: T[], now: number, glideMs: number) {
    const shown = new Map(this.at(now).map((p) => [p.item.id, p]));
    this.corrections.clear();
    for (const item of items) {
      const old = shown.get(item.id);
      if (!old) continue;
      const next = along(item, 0);
      const lon = old.lon - next.lon;
      const lat = old.lat - next.lat;
      if (Math.abs(lon) + Math.abs(lat) < MAX_GLIDE_DEGREES) this.corrections.set(item.id, { lon, lat });
    }
    this.items = items;
    this.receivedAt = now;
    this.glideMs = glideMs;
  }

  gliding(now: number) {
    return now < this.receivedAt + this.glideMs;
  }

  at(now: number): Placed<T>[] {
    const elapsed = now - this.receivedAt;
    const left = this.glideMs ? Math.max(0, 1 - elapsed / this.glideMs) : 0;
    const fade = left * left * (3 - 2 * left);
    return this.items.map((item) => {
      const p = along(item, elapsed / 1000);
      const c = fade > 0 ? this.corrections.get(item.id) : undefined;
      return { item, lon: p.lon + (c?.lon ?? 0) * fade, lat: p.lat + (c?.lat ?? 0) * fade, heading: p.heading };
    });
  }
}
