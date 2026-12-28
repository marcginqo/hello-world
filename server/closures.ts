import type { Closure, ClosuresResponse } from '../shared/types.ts';
import { Source } from './source.ts';

/** Highways and major bridges in Metro Vancouver and the Fraser Valley. */
const DRIVEBC_URL =
  'https://api.open511.gov.bc.ca/events?format=json&status=ACTIVE&limit=300&bbox=-123.35,48.99,-121.75,49.45';

/**
 * The layer behind the City of Vancouver's Road Ahead map. It also lists parking
 * bays, sidewalks and scaffolding, which are left out here. It holds names and
 * phone numbers of contacts too, so only the fields we show are requested.
 */
const VANCOUVER_URL =
  'https://services3.arcgis.com/qrcTTRTwUoS8N47o/ArcGIS/rest/services/Road_Ahead_View/FeatureServer/0/query?' +
  new URLSearchParams({
    where: "today='Y' AND UPPER(trafficimpact) IN ('FULL CLOSURE','REDUCED LANES','INTERMITTENT CLOSURE','ALTERNATING TRAFFIC')",
    outFields: 'objectid,title,locationdescription,scheduledescription,scheduleserialized,trafficimpact,schedulestartdate,scheduleenddate',
    outSR: '4326', geometryPrecision: '5', resultRecordCount: '2000', f: 'geojson',
  });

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
      detail, until, lon: at[0], lat: at[1], line, area: null, source: 'DriveBC',
    }];
  });
}

type Polygon = LngLat[][];

interface VancouverFeature {
  geometry: { type: 'Polygon'; coordinates: Polygon } | { type: 'MultiPolygon'; coordinates: Polygon[] } | null;
  properties: {
    objectid: number;
    title: string | null;
    locationdescription: string | null;
    scheduledescription: string | null;
    scheduleserialized: string | null;
    trafficimpact: string;
    schedulestartdate: number | null;
    scheduleenddate: number | null;
  };
}

function inside([x, y]: LngLat, ring: LngLat[]): boolean {
  let within = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i]!;
    const [bx, by] = ring[j]!;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) within = !within;
  }
  return within;
}

/** A spot for the sign that is on the closed street, also when that street bends. */
export function signSpot(polygons: Polygon[]): LngLat {
  let best = polygons[0]![0]![0]!;
  let bestSize = 0;
  for (const [ring] of polygons) {
    const corners = ring!.slice(0, -1);
    corners.forEach((b, i) => {
      const a = corners.at(i - 1)!;
      const c = corners[(i + 1) % corners.length]!;
      const middle: LngLat = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3];
      const size = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]));
      if (size > bestSize && inside(middle, corners)) {
        bestSize = size;
        best = middle;
      }
    });
  }
  return best;
}

/** True if the closure only applies on some days or during some hours. */
function isPartTime(serialized: string | null): boolean {
  try {
    const { RecurringSchedules: rules } = JSON.parse(serialized ?? '{}') as {
      RecurringSchedules?: { Days?: number[]; DailyStartTime?: string | null; DailyEndTime?: string | null }[];
    };
    return !!rules?.length && rules.every(({ Days, DailyStartTime: from, DailyEndTime: to }) =>
      (Days?.length ?? 7) < 7 || (!!from && !(from.startsWith('00:00') && to?.startsWith('23:59'))));
  } catch {
    return false;
  }
}

/** Titles are written for city staff: drop their tags and file numbers. */
function cleanTitle(title: string | null): string {
  const clean = (title ?? '').replace(/^(\s|\[[^\]]*\]|TO-[\d-]+|-|NO signage request:?|Placeholder\b)+/i, '').trim();
  return !clean || /^Temporary Occupancy Permit$/i.test(clean) ? 'Street work under permit' : clean;
}

const VANCOUVER_STATUS: Record<string, string> = {
  'reduced lanes': 'Fewer lanes', 'intermittent closure': 'Closed now and then', 'alternating traffic': 'Traffic takes turns',
};

export function parseVancouver(features: VancouverFeature[], now: number): Closure[] {
  return features.flatMap(({ geometry, properties: p }): Closure[] => {
    const over = p.scheduleenddate !== null && p.scheduleenddate / 1000 < now;
    if (!geometry || over || (p.schedulestartdate ?? 0) / 1000 > now) return [];
    const area = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    if (!area[0]?.[0]?.length) return [];
    const impact = p.trafficimpact.toLowerCase();
    const full = impact === 'full closure';
    const partTime = isPartTime(p.scheduleserialized);
    const [lon, lat] = round(signSpot(area));
    return [{
      id: `vancouver-${p.objectid}`,
      kind: full && !partTime ? 'closed' : 'limited',
      status: !full ? (VANCOUVER_STATUS[impact] ?? 'Restricted') : partTime ? 'Closed at certain times' : 'Closed',
      title: cleanTitle(p.title),
      detail: [p.locationdescription, p.scheduledescription]
        .map((text) => (text ?? '').replace(/[ \t]+/g, ' ').trim()).filter(Boolean).join('\n'),
      // The schedule above already says until when.
      until: null, lon, lat, line: null, area, source: 'City of Vancouver',
    }];
  });
}

const driveBc = new Source<{ events: DriveBcEvent[] }>('DriveBC', {
  url: DRIVEBC_URL, refreshSeconds: 300, keepSeconds: 3600, check: (data, now) => parseDriveBc(data.events, now),
});
const vancouver = new Source<{ features: VancouverFeature[] }>('City of Vancouver', {
  url: VANCOUVER_URL, refreshSeconds: 900, keepSeconds: 6 * 3600, check: (data, now) => parseVancouver(data.features, now),
});

export async function readClosures(now: number): Promise<ClosuresResponse> {
  const [highways, streets] = await Promise.all([driveBc.read(now), vancouver.read(now)]);
  return {
    missing: [...(highways ? [] : [driveBc.name]), ...(streets ? [] : [vancouver.name])],
    closures: [
      ...(highways ? parseDriveBc(highways.events, now) : []),
      ...(streets ? parseVancouver(streets.features, now) : []),
    ],
  };
}
