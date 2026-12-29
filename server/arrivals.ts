import type { StopResponse } from '../shared/types.ts';
import { serviceDate, serviceDayStart } from '../shared/time.ts';
import { runsOn } from './rail.ts';
import { type LiveTrip, withoutRoute } from './realtime.ts';
import type { StaticData } from './static.ts';

type Group = StopResponse['groups'][number];

/** One vehicle calling at a stop. */
export interface Call extends Omit<Group, 'arrivals'> {
  time: number;
  live: boolean;
  /** It ends its trip here, so nobody can board. */
  ends: boolean;
}

const PER_GROUP = 2;
const SAME = 30;
const VARIANT_WITHIN = 90 * 60;
const HORIZON = 24 * 3600;

/** The next two vehicles of each route and destination, soonest first. */
export function groupCalls(calls: Call[], now: number, horizon = HORIZON): Group[] {
  const coming = calls.filter((c) => c.time > now - 15 && c.time < now + horizon).sort((a, b) => a.time - b.time);
  const departing = coming.filter((c) => !c.ends);
  const groups = new Map<string, Group>();
  // At a stop where every trip ends, arrivals are all there is to show.
  for (const { time, live, ends: _, ...group } of departing.length ? departing : coming) {
    const key = `${group.route}|${group.lineId}|${group.headsign}`;
    if (!groups.has(key)) groups.set(key, { ...group, arrivals: [] });
    const { arrivals } = groups.get(key)!;
    const previous = arrivals.at(-1);
    // The timetable lists some trains twice, a second apart.
    if (previous && !live && !previous.live && time - previous.time < SAME) continue;
    if (arrivals.length < PER_GROUP) arrivals.push({ time, live });
  }
  // Leave out odd destinations that a route only serves much later in the day.
  const soonest = new Map<string, number>();
  return [...groups.values()].filter(({ route, lineId, arrivals }) => {
    const key = `${route}|${lineId}`;
    const first = arrivals[0]!.time;
    if (!soonest.has(key)) soonest.set(key, first);
    return first - soonest.get(key)! < VARIANT_WITHIN;
  });
}

/** Buses due at a stop: by GPS where the bus is being tracked, otherwise by timetable. */
export function busStop(
  data: StaticData, system: 'translink' | 'bctransit', stopId: string, live: Map<string, LiveTrip>, now: number,
  /** Trips that won't run, with the moment until which that holds. */
  cancelled: ReadonlyMap<string, number> = new Map(),
): Omit<StopResponse, 'id' | 'now'> | null {
  const stop = data.stops.get(stopId);
  if (!stop) return null;
  const rows = data.stopTimes.at(stopId);
  const calls: Call[] = [];
  // Trips after midnight belong to the previous service day.
  for (const day of [-1, 0, 1]) {
    const date = serviceDate(now, day);
    const start = serviceDayStart(date);
    const running = new Map<string, boolean>();
    for (const { row, time } of rows) {
      const trip = data.tripOfRow(row);
      if (!trip) continue;
      const tracked = live.get(trip.id);
      const delay = tracked?.dayStart === start ? tracked.delay : null;
      const due = start + time + (delay ?? 0);
      // A bus that reports its position is running after all.
      if (delay === null && due <= (cancelled.get(trip.id) ?? 0)) continue;
      if (due < now - 60 || due > now + HORIZON) continue;
      if (!running.has(trip.serviceId)) running.set(trip.serviceId, runsOn(data.calendar, trip.serviceId, date));
      if (!running.get(trip.serviceId)) continue;
      const route = data.routes.get(trip.routeId)?.shortName ?? '';
      calls.push({
        system, route, lineId: null, headsign: withoutRoute(trip.headsign, route),
        time: due, live: delay !== null, ends: row === trip.first + trip.count - 1,
      });
    }
  }
  return { name: stop.name, lon: stop.lon, lat: stop.lat, code: stop.code || null, groups: groupCalls(calls, now) };
}
