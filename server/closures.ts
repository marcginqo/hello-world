import type { Closure, ClosuresResponse } from '../shared/types.ts';

/**
 * DriveBC covers highways and major bridges in Metro Vancouver and the Fraser
 * Valley. The City of Vancouver's own closure data stopped being updated in
 * September 2026, so city streets are left out rather than shown wrongly.
 */
const URL =
  'https://api.open511.gov.bc.ca/events?format=json&status=ACTIVE&limit=300&bbox=-123.35,48.99,-121.75,49.45';
const REFRESH_SECONDS = 300;
/** After this long without an answer, showing nothing beats showing old news. */
const KEEP_SECONDS = 3600;

type LngLat = [number, number];

interface DriveBcEvent {
  id: string;
  description?: string;
  event_type?: string;
  severity?: string;
  schedule?: { intervals?: string[] };
  geography?: { type: string; coordinates: unknown };
  roads?: { name?: string; from?: string; state?: string; direction?: string }[];
}

const DIRECTIONS: Record<string, string> = { N: 'northbound', E: 'eastbound', S: 'southbound', W: 'westbound' };

const round = ([lon, lat]: number[]): LngLat => [Math.round(lon! * 1e5) / 1e5, Math.round(lat! * 1e5) / 1e5];
const utc = (time: string | undefined) => (time ? Date.parse(`${time}Z`) / 1000 : null);

/** Closed roads, major delays and incidents; the many small roadworks are left out. */
export function parseDriveBc(events: DriveBcEvent[], now: number): Closure[] {
  return events.flatMap((event): Closure[] => {
    const road = event.roads?.[0];
    const closed = event.roads?.some((r) => r.state === 'CLOSED') ?? false;
    const incident = event.event_type === 'INCIDENT';
    if (!closed && !incident && event.severity !== 'MAJOR') return [];

    const [start, end] = (event.schedule?.intervals?.[0] ?? '').split('/');
    const until = utc(end);
    if ((utc(start) ?? 0) > now || (until !== null && until < now)) return [];

    const line = event.geography?.type === 'LineString' ? (event.geography.coordinates as number[][]).map(round) : null;
    const at = event.geography?.type === 'Point'
      ? round(event.geography.coordinates as number[])
      : line?.[Math.floor(line.length / 2)];
    if (!at) return [];

    // Drop only the update times: operators add important notes after them.
    const detail = (event.description ?? '')
      .replace(/(Last|Next) update: [^.]*? at \d{1,2}:\d\d ?[ap]m [A-Z]{3}\.?/gi, ' ')
      .replace(/\s+/g, ' ').trim();
    // The feed calls a road closed all day even if it only closes at night, or if traffic is moved over.
    const partTime = /\bFrom \d{1,2}:\d\d [AP]M to \d{1,2}:\d\d [AP]M/.test(detail);
    const moved = /\btraffic (will be|is|has been) (shifted|diverted|rerouted)/i.test(detail);
    const name = (road?.name === 'Other Roads' ? road.from : road?.name) || 'Road';
    return [{
      id: event.id,
      kind: closed && !partTime && !moved ? 'closed' : 'limited',
      status: !closed ? (incident ? 'Incident' : 'Major delays')
        : partTime ? 'Closed at certain times'
        : moved ? 'Traffic moved to other lanes'
        : 'Road closed',
      title: [name, DIRECTIONS[road?.direction ?? '']].filter(Boolean).join(' '),
      detail, until, lon: at[0], lat: at[1], line,
    }];
  });
}

let events: DriveBcEvent[] = [];
let updatedAt = 0;
let lastAttempt = 0;
let inFlight: Promise<void> | null = null;

async function download(now: number): Promise<void> {
  try {
    const res = await fetch(URL, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const next = ((await res.json()) as { events: DriveBcEvent[] }).events;
    parseDriveBc(next, now);
    events = next;
    updatedAt = now;
  } catch (err) {
    console.warn(`[closures] ${(err as Error).message}`);
  }
}

/** Downloads only while someone is watching, at most every few minutes. */
export async function readClosures(now: number): Promise<ClosuresResponse> {
  if (!inFlight && now - lastAttempt >= REFRESH_SECONDS) {
    lastAttempt = now;
    inFlight = download(now).finally(() => (inFlight = null));
  }
  if (now - updatedAt > KEEP_SECONDS) await inFlight;
  const ok = now - updatedAt <= KEEP_SECONDS;
  return { ok, closures: ok ? parseDriveBc(events, now) : [] };
}
