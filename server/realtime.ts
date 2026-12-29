import GtfsRealtime from 'gtfs-realtime-bindings';
import type { Bus, BusSystem, SourceStatus, TripResponse } from '../shared/types.ts';
import type { DailyQuota } from './quota.ts';
import { serviceDate, serviceDayStart } from '../shared/time.ts';
import { atKerb, pathWithTail, project, shapeCoordinates, timeAt, type Schedule, type Shape } from './motion.ts';
import type { StaticData } from './static.ts';

const { FeedMessage } = GtfsRealtime.transit_realtime;

/** A bus that hasn't reported for this long is dropped rather than shown frozen. */
const MAX_AGE = 10 * 60;

/** Stop guessing this long after a report; the bus then waits for its next one. */
const MAX_PREDICTION = 4 * 60;
/** Movement sent per response; browsers ask again well before it runs out. */
const AHEAD = 45;
/** Road already covered, so the bus lines up with the street behind it. */
const TAIL = 6;
/** Further from its route than this, a bus is on a detour and can't be predicted. */
const MAX_OFF_ROUTE_METRES = 120;

const OCCUPANCY: Record<number, string> = {
  0: 'Empty',
  1: 'Many seats available',
  2: 'Few seats available',
  3: 'Standing room only',
  4: 'Crushed standing room only',
  5: 'Full',
  6: 'Not accepting passengers',
};

/** TransLink repeats the route in its headsigns: "23 Pacific/To Main St Station". */
export function withoutRoute(headsign: string, route: string): string {
  const [first = '', ...rest] = headsign.split(' ');
  return route && rest.length && first.replace(/^0+(?=\d)/, '') === route ? rest.join(' ') : headsign;
}

/** A reported bus placed on its timetable, ready to be moved along its route. */
export interface TrackedBus extends Omit<Bus, 'path' | 'delay'> {
  placement: {
    shape: Shape;
    schedule: Schedule;
    /** Where the bus was in its timetable when it reported, however late it runs. */
    scheduleTime: number;
    /** Epoch seconds from which it moves: the report, or departure if it is waiting to start. */
    movesFrom: number;
    delay: number;
    /** Epoch seconds its timetable counts from. */
    dayStart: number;
  } | null;
}

function place(
  timetable: StaticData | null,
  tripId: string,
  stopSequence: number | null,
  lon: number,
  lat: number,
  reportedAt: number,
): TrackedBus['placement'] {
  const trip = timetable?.trips.get(tripId);
  const shape = timetable?.shapes.get(trip?.shapeId ?? '');
  if (!timetable || !trip || !shape || trip.count < 2 || shape.distances.length < 2) return null;
  const schedule = timetable.stopTimes.schedule(trip);
  if (schedule.times.length < 2) return null;

  // Routes can cross or double back on themselves, so look near the current stop first.
  const near = (sequence: number) =>
    stopSequence === null ? null : timetable.stopTimes.stopDistance(trip, stopSequence + sequence);
  let spot = project(shape, lon, lat, near(-2) ?? 0, near(1) ?? Infinity);
  if (spot.metresOff > MAX_OFF_ROUTE_METRES) spot = project(shape, lon, lat, 0, Infinity);
  if (spot.metresOff > MAX_OFF_ROUTE_METRES) return null;

  const scheduleTime = timeAt(schedule, spot.distance);
  // The trip may belong to yesterday's service; take the day that fits best.
  const [yesterday, today] = [-1, 0].map((day) => serviceDayStart(serviceDate(reportedAt, day))) as [number, number];
  const delayFrom = (start: number) => reportedAt - start - scheduleTime;
  const dayStart = Math.abs(delayFrom(yesterday)) < Math.abs(delayFrom(today)) ? yesterday : today;
  const delay = delayFrom(dayStart);
  // Early at its first stop, a bus waits there for departure time.
  const waiting = scheduleTime - schedule.times[0]! < 30 && delay < 0;
  return {
    shape, schedule, scheduleTime, dayStart,
    movesFrom: waiting ? reportedAt - delay : reportedAt,
    delay: waiting ? 0 : Math.round(delay),
  };
}

/** Moves a bus along its route at timetable pace, starting from its last report. */
export function predict({ placement, ...bus }: TrackedBus, now: number): Bus {
  const delay = placement?.delay ?? null;
  if (!placement || now - bus.reportedAt > MAX_PREDICTION) return { ...bus, delay, path: [] };
  const { shape, schedule, scheduleTime, movesFrom } = placement;
  const latest = Math.min(now + AHEAD, bus.reportedAt + MAX_PREDICTION);
  const last = schedule.times.at(-1)!;
  const moved = (at: number) => Math.min(last, scheduleTime + Math.max(0, at - movesFrom));
  const wait = Math.max(0, movesFrom - now);
  const path = pathWithTail(shape, schedule, moved(now), moved(latest), TAIL, wait);
  return { ...bus, delay, path };
}

export function busTrip(timetable: StaticData, bus: TrackedBus): TripResponse | null {
  const trip = timetable.trips.get(bus.tripId);
  if (!trip || trip.count < 2) return null;
  const shape = timetable.shapes.get(trip.shapeId);
  const schedule = timetable.stopTimes.schedule(trip);
  const day = bus.placement?.dayStart ?? serviceDayStart(serviceDate(bus.reportedAt));
  return {
    coordinates: shape ? shapeCoordinates(shape) : [],
    stops: timetable.stopTimes.stopsOf(trip).flatMap(({ stopId, distance }) => {
      const stop = timetable.stops.get(stopId);
      return stop ? [{
        id: `${bus.system}:${stopId}`, name: stop.name, ...(shape ? atKerb(shape, stop, distance) : { lon: stop.lon, lat: stop.lat }),
        time: Math.round(day + timeAt(schedule, distance)),
      }] : [];
    }),
  };
}

export function decodeBuses(
  bytes: Uint8Array,
  system: BusSystem,
  timetable: StaticData | null,
  now: number,
): TrackedBus[] {
  const feed = FeedMessage.decode(bytes);
  const buses: TrackedBus[] = [];
  for (const { id, vehicle: v } of feed.entity) {
    if (!v?.position) continue;
    const { latitude: lat, longitude: lon, bearing, speed } = v.position;
    if (!lat || !lon) continue;
    const reportedAt = Number(v.timestamp) || Number(feed.header.timestamp) || now;
    if (now - reportedAt > MAX_AGE) continue;
    const tripId = v.trip?.tripId ?? '';
    const route = timetable?.routes.get(v.trip?.routeId ?? '');
    // protobufjs puts defaults on the prototype; only trust fields actually sent.
    const sent = (o: object, key: string) => Object.hasOwn(o, key);
    buses.push({
      id: `${system}:${v.vehicle?.id || id}`,
      system,
      tripId,
      route: route?.shortName ?? '',
      routeName: route?.longName ?? '',
      headsign: withoutRoute(
        timetable?.trips.get(tripId)?.headsign ?? '',
        route?.shortName ?? '',
      ),
      lat,
      lon,
      bearing: sent(v.position, 'bearing') ? (bearing ?? null) : null,
      speedKmh: sent(v.position, 'speed') ? Math.round((speed ?? 0) * 3.6) : null,
      nextStop: timetable?.stops.get(v.stopId ?? '')?.name ?? null,
      occupancy: sent(v, 'occupancyStatus')
        ? (OCCUPANCY[v.occupancyStatus as unknown as number] ?? null)
        : null,
      reportedAt,
      placement: place(
        timetable, tripId,
        sent(v, 'currentStopSequence') ? (v.currentStopSequence ?? null) : null,
        lon, lat, reportedAt,
      ),
    });
  }
  return buses;
}

/** How a tracked trip is running, on the service day that started at `dayStart`. */
export interface LiveTrip {
  dayStart: number;
  delay: number;
}

/** Beyond this, the bus is more likely logged on to the wrong trip than really that far off. */
const BELIEVABLE_DELAY = 40 * 60;

interface FeedOptions {
  system: BusSystem;
  /** Null when a required key is missing. */
  url: string | null;
  pollSeconds: number;
  quota?: DailyQuota;
  timetable: () => StaticData | null;
}

/**
 * Fetches only when a viewer asks and the last copy is old enough, so every
 * viewer shares one request and an unwatched server makes none.
 */
export class BusFeed {
  private bytes: Uint8Array | null = null;
  private decoded: { bytes: Uint8Array; timetable: StaticData | null; buses: TrackedBus[] } | null = null;
  private updatedAt: number | null = null;
  private lastAttempt = 0;
  private failure: Pick<SourceStatus, 'state' | 'message'> | null = null;
  private inFlight: Promise<void> | null = null;

  constructor(private readonly options: FeedOptions) {}

  /** Starts a download if one is due, and waits for it only when there is nothing recent to show. */
  async refresh(now: number): Promise<void> {
    const { url, pollSeconds } = this.options;
    if (!url) return;
    if (!this.inFlight && now - this.lastAttempt >= pollSeconds) {
      this.lastAttempt = now;
      this.inFlight = this.fetch(url, now).finally(() => (this.inFlight = null));
    }
    if (this.inFlight && now - (this.updatedAt ?? 0) > pollSeconds * 2) await this.inFlight;
  }

  read(now: number): { buses: Bus[]; status: SourceStatus } {
    const { url, pollSeconds, system, timetable } = this.options;
    if (!url) {
      return {
        buses: [],
        status: {
          state: 'needs_key',
          message: 'Add TRANSLINK_API_KEY to the .env file and restart the server.',
          updatedAt: null,
          pollSeconds,
        },
      };
    }
    const failed = this.failure;
    return {
      buses: this.track(system, timetable(), now)
        .filter((bus) => now - bus.reportedAt <= MAX_AGE)
        .map((bus) => predict(bus, now)),
      status: {
        state: !failed ? 'ok' : this.bytes && failed.state === 'error' ? 'stale' : failed.state,
        message: failed?.message ?? null,
        updatedAt: this.updatedAt,
        pollSeconds,
      },
    };
  }

  /** Route and stops of a bus by its id. */
  tripOf(id: string): TripResponse | null {
    const bus = this.decoded?.buses.find((b) => b.id === id);
    const timetable = this.decoded?.timetable;
    return bus && timetable ? busTrip(timetable, bus) : null;
  }

  liveTrips(now: number): Map<string, LiveTrip> {
    return new Map((this.decoded?.buses ?? []).flatMap(({ tripId, placement, reportedAt }) =>
      placement && now - reportedAt <= MAX_AGE && Math.abs(placement.delay) <= BELIEVABLE_DELAY
        ? [[tripId, { dayStart: placement.dayStart, delay: placement.delay }] as const]
        : []));
  }

  /** Placing buses on their routes is the slow part, so it happens once per download. */
  private track(system: BusSystem, timetable: StaticData | null, now: number): TrackedBus[] {
    if (!this.bytes) return [];
    if (this.decoded?.bytes !== this.bytes || this.decoded.timetable !== timetable) {
      const buses = decodeBuses(this.bytes, system, timetable, now);
      this.decoded = { bytes: this.bytes, timetable, buses };
    }
    return this.decoded.buses;
  }

  private async fetch(url: string, now: number): Promise<void> {
    if (this.options.quota && !this.options.quota.take(now)) {
      this.failure = { state: 'quota', message: 'Daily request limit reached. Buses return tomorrow.' };
      return;
    }
    // Messages here reach the browser: never include the URL, it carries the key.
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
      if (res.status === 401 || res.status === 403) {
        this.failure = { state: 'error', message: 'The feed refused the request. Check the API key.' };
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      FeedMessage.decode(bytes);
      this.bytes = bytes;
      this.updatedAt = now;
      this.failure = null;
    } catch {
      this.failure = { state: 'error', message: 'The feed is not responding. Retrying.' };
    }
  }
}
