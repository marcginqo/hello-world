import GtfsRealtime from 'gtfs-realtime-bindings';
import type { Bus, BusSystem, SourceStatus } from '../shared/types.ts';
import type { DailyQuota } from './quota.ts';
import type { StaticData } from './static.ts';

const { FeedMessage } = GtfsRealtime.transit_realtime;

/** A bus that hasn't reported for this long is dropped rather than shown frozen. */
const MAX_AGE = 10 * 60;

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

export function decodeBuses(
  bytes: Uint8Array,
  system: BusSystem,
  timetable: StaticData | null,
  now: number,
): Bus[] {
  const feed = FeedMessage.decode(bytes);
  const buses: Bus[] = [];
  for (const { id, vehicle: v } of feed.entity) {
    if (!v?.position) continue;
    const { latitude: lat, longitude: lon, bearing, speed } = v.position;
    if (!lat || !lon) continue;
    const reportedAt = Number(v.timestamp) || Number(feed.header.timestamp) || now;
    if (now - reportedAt > MAX_AGE) continue;
    const route = timetable?.routes.get(v.trip?.routeId ?? '');
    // protobufjs puts defaults on the prototype; only trust fields actually sent.
    const sent = (o: object, key: string) => Object.hasOwn(o, key);
    buses.push({
      id: `${system}:${v.vehicle?.id || id}`,
      system,
      route: route?.shortName ?? '',
      routeName: route?.longName ?? '',
      headsign: withoutRoute(
        timetable?.headsigns.get(v.trip?.tripId ?? '') ?? '',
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
    });
  }
  return buses;
}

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
  private updatedAt: number | null = null;
  private lastAttempt = 0;
  private failure: Pick<SourceStatus, 'state' | 'message'> | null = null;
  private inFlight: Promise<void> | null = null;

  constructor(private readonly options: FeedOptions) {}

  async read(now: number): Promise<{ buses: Bus[]; status: SourceStatus }> {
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
    if (!this.inFlight && now - this.lastAttempt >= pollSeconds) {
      this.lastAttempt = now;
      this.inFlight = this.fetch(url, now).finally(() => (this.inFlight = null));
    }
    // Wait only when there is nothing recent to show.
    if (this.inFlight && now - (this.updatedAt ?? 0) > pollSeconds * 2) await this.inFlight;

    return {
      buses: this.bytes ? decodeBuses(this.bytes, system, timetable(), now) : [],
      status: {
        state: this.failure ? (this.bytes && this.failure.state === 'error' ? 'stale' : this.failure.state) : 'ok',
        message: this.failure?.message ?? null,
        updatedAt: this.updatedAt,
        pollSeconds,
      },
    };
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
