import type { Path } from '../shared/types.ts';

export interface Shape {
  lons: number[];
  lats: number[];
  /** Distance along the shape at each point, in the feed's own unit. */
  distances: number[];
}

/** When a trip is due at each distance along its shape. Both arrays only ever rise. */
export interface Schedule {
  /** Seconds since the start of the service day. */
  times: number[];
  distances: number[];
}

/** Track or road detail finer than this is not worth sending. */
const MIN_STEP_METRES = 8;

export function metresBetween(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const x = (lon2 - lon1) * Math.cos((lat1 * Math.PI) / 180);
  return Math.hypot(x, lat2 - lat1) * 111_320;
}

/** Index of the last value <= target, at least 0. */
function lastAtOrBefore(values: number[], target: number): number {
  let lo = 0;
  let hi = values.length;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (values[mid]! <= target) lo = mid;
    else hi = mid;
  }
  return lo;
}

function interpolate(xs: number[], ys: number[], x: number): number {
  const i = Math.min(lastAtOrBefore(xs, x), xs.length - 2);
  const span = xs[i + 1]! - xs[i]!;
  const f = span > 0 ? Math.min(1, Math.max(0, (x - xs[i]!) / span)) : 0;
  return ys[i]! + (ys[i + 1]! - ys[i]!) * f;
}

export const distanceAt = (s: Schedule, time: number) => interpolate(s.times, s.distances, time);
export const timeAt = (s: Schedule, distance: number) => interpolate(s.distances, s.times, distance);

export function locate(shape: Shape, schedule: Schedule, time: number) {
  const d = distanceAt(schedule, time);
  return { lon: interpolate(shape.distances, shape.lons, d), lat: interpolate(shape.distances, shape.lats, d) };
}

/**
 * Some feeds round to the minute, giving several stops the same time. Keeping
 * the first of each group spreads the travel out instead of making it jump.
 */
export function smoothSchedule(times: number[], distances: number[]): Schedule {
  const out: Schedule = { times: [], distances: [] };
  times.forEach((time, i) => {
    if (i === 0 || time > out.times.at(-1)!) {
      out.times.push(time);
      out.distances.push(distances[i]!);
    }
  });
  const end = distances.at(-1)!;
  if (end > out.distances.at(-1)!) {
    out.times.push(out.times.at(-1)! + 30);
    out.distances.push(end);
  }
  return out;
}

/** Nearest point on the shape, looking only between two distances. */
export function project(shape: Shape, lon: number, lat: number, from: number, to: number) {
  const { lons, lats, distances } = shape;
  const k = Math.cos((lat * Math.PI) / 180);
  let best = { distance: 0, metresOff: Infinity };
  for (let i = lastAtOrBefore(distances, from); i < distances.length - 1; i++) {
    if (distances[i]! > to) break;
    const ax = (lons[i]! - lon) * k;
    const ay = lats[i]! - lat;
    const dx = (lons[i + 1]! - lons[i]!) * k;
    const dy = lats[i + 1]! - lats[i]!;
    const length2 = dx * dx + dy * dy;
    const f = length2 > 0 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / length2)) : 0;
    const metresOff = Math.hypot(ax + dx * f, ay + dy * f) * 111_320;
    if (metresOff < best.metresOff) {
      best = { distance: distances[i]! + (distances[i + 1]! - distances[i]!) * f, metresOff };
    }
  }
  return best;
}

const KERB_METRES = 6;

/**
 * Where to draw a bus stop: at the right-hand kerb, as buses here drive on the
 * right. TransLink's stops nearly all are there already, but BC Transit's lie
 * on the route line itself.
 */
export function atKerb(shape: Shape, stop: { lon: number; lat: number }, distance: number): { lon: number; lat: number } {
  const { lons, lats, distances } = shape;
  if (distances.length < 2) return stop;
  const near = distances.at(-1)! / 50;
  const spot = project(shape, stop.lon, stop.lat, distance - near, distance + near);
  const i = Math.min(lastAtOrBefore(distances, spot.distance), distances.length - 2);
  const k = Math.cos((stop.lat * Math.PI) / 180);
  const dx = (lons[i + 1]! - lons[i]!) * k;
  const dy = lats[i + 1]! - lats[i]!;
  const length = Math.hypot(dx, dy);
  if (!length) return stop;
  // Metres to the right of the route; negative is left.
  const right = (((stop.lon - lons[i]!) * k * dy - (stop.lat - lats[i]!) * dx) / length) * 111_320;
  // Far off the line, it is a corner or a bay, and the feed knows better.
  if (right > 4 || right < -8 || spot.metresOff > 8) return stop;
  const shift = (KERB_METRES - right) / 111_320 / length;
  return { lon: stop.lon + (dy * shift) / k, lat: stop.lat - dx * shift };
}

/**
 * The route a vehicle follows between two schedule times, as a flat list of
 * [seconds from the start, lon, lat, …] that the browser plays back.
 */
export function pathBetween(shape: Shape, schedule: Schedule, start: number, end: number): Path {
  const path: Path = [];
  const add = (time: number, lon: number, lat: number, always: boolean) => {
    const n = path.length;
    if (!always && n && metresBetween(path[n - 2]!, path[n - 1]!, lon, lat) < MIN_STEP_METRES) return;
    path.push(Math.round((time - start) * 10) / 10, Math.round(lon * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6);
  };
  const addAt = (time: number) => {
    const { lon, lat } = locate(shape, schedule, time);
    add(time, lon, lat, true);
  };

  addAt(start);
  const { times, distances } = schedule;
  for (let i = lastAtOrBefore(times, start); i < times.length - 1 && times[i]! < end; i++) {
    const t0 = times[i]!;
    const t1 = times[i + 1]!;
    if (t0 > start) addAt(t0);
    const d0 = distances[i]!;
    const d1 = distances[i + 1]!;
    if (d1 <= d0) continue;
    for (let j = lastAtOrBefore(shape.distances, d0) + 1; j < shape.distances.length; j++) {
      const d = shape.distances[j]!;
      if (d >= d1) break;
      const time = t0 + ((d - d0) / (d1 - d0)) * (t1 - t0);
      if (time >= end) break;
      if (time > start) add(time, shape.lons[j]!, shape.lats[j]!, false);
    }
  }
  if (end > start) addAt(end);
  return path;
}

/**
 * Like pathBetween, but with the stretch just travelled in front of it, at
 * negative times. `wait` holds the vehicle in place before it moves on.
 */
export function pathWithTail(
  shape: Shape,
  schedule: Schedule,
  start: number,
  end: number,
  tail: number,
  wait = 0,
): Path {
  const tailStart = Math.max(schedule.times[0]!, start - tail);
  const ahead = pathBetween(shape, schedule, start, end);
  for (let i = 0; i < ahead.length; i += 3) ahead[i] = ahead[i]! + wait;
  if (tailStart >= start) return ahead;
  const behind = pathBetween(shape, schedule, tailStart, start);
  for (let i = 0; i < behind.length; i += 3) {
    behind[i] = Math.round((behind[i]! - (start - tailStart)) * 10) / 10;
  }
  return [...behind.slice(0, wait > 0 ? undefined : -3), ...ahead];
}

export const shapeCoordinates = (shape: Shape) =>
  shape.lons.map((lon, i): [number, number] => [lon, shape.lats[i]!]);
