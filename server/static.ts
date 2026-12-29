import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import { config } from './config.ts';
import { readZipTables, type Row } from './csv.ts';
import { smoothSchedule, type Schedule, type Shape } from './motion.ts';

export interface Route {
  id: string;
  shortName: string;
  longName: string;
  color: string;
  type: number;
}

export interface Trip {
  id: string;
  routeId: string;
  serviceId: string;
  headsign: string;
  shapeId: string;
  /** Position and number of this trip's rows in StopTimes. */
  first: number;
  count: number;
}

/** Millions of rows, so kept in typed arrays: about 14 bytes each. */
export class StopTimes {
  length = 0;
  private times = new Int32Array(1 << 16);
  private distances = new Float32Array(1 << 16);
  private sequences = new Uint16Array(1 << 16);
  /** Index into stopIds, because the same few thousand stops keep coming back. */
  private stops = new Uint32Array(1 << 16);
  private readonly stopIds: string[] = [];
  private readonly stopIndex = new Map<string, number>();

  push(time: number, distance: number, sequence: number, stopId: string) {
    let stop = this.stopIndex.get(stopId);
    if (stop === undefined) {
      stop = this.stopIds.push(stopId) - 1;
      this.stopIndex.set(stopId, stop);
    }
    if (this.length === this.times.length) {
      const grow = <T extends Int32Array | Float32Array | Uint16Array | Uint32Array>(old: T, next: T) => {
        next.set(old);
        return next;
      };
      const size = Math.ceil(this.length * 1.5);
      this.times = grow(this.times, new Int32Array(size));
      this.distances = grow(this.distances, new Float32Array(size));
      this.sequences = grow(this.sequences, new Uint16Array(size));
      this.stops = grow(this.stops, new Uint32Array(size));
    }
    this.times[this.length] = time;
    this.distances[this.length] = distance;
    this.stops[this.length] = stop;
    this.sequences[this.length++] = sequence;
  }

  /** Rows sorted by stop, and where each stop's rows begin. Built on first use. */
  private byStop: { starts: Uint32Array; rows: Uint32Array } | null = null;

  private index() {
    if (this.byStop?.rows.length !== this.length) {
      const starts = new Uint32Array(this.stopIds.length + 1);
      for (let row = 0; row < this.length; row++) starts[this.stops[row]! + 1]!++;
      for (let i = 1; i < starts.length; i++) starts[i]! += starts[i - 1]!;
      const rows = new Uint32Array(this.length);
      const free = starts.slice();
      for (let row = 0; row < this.length; row++) rows[free[this.stops[row]!]!++] = row;
      this.byStop = { starts, rows };
    }
    return this.byStop!;
  }

  has(stopId: string): boolean {
    return this.stopIndex.has(stopId);
  }

  /** Every call at a stop, as row numbers with timetable seconds. */
  at(stopId: string): { row: number; time: number }[] {
    const stop = this.stopIndex.get(stopId);
    if (stop === undefined) return [];
    const { starts, rows } = this.index();
    return Array.from(rows.subarray(starts[stop]!, starts[stop + 1]!), (row) => ({ row, time: this.times[row]! }));
  }

  schedule({ first, count }: Pick<Trip, 'first' | 'count'>): Schedule {
    return smoothSchedule(
      [...this.times.subarray(first, first + count)],
      [...this.distances.subarray(first, first + count)],
    );
  }

  /** A trip's stops in order, with their distance along the route. */
  stopsOf({ first, count }: Pick<Trip, 'first' | 'count'>): { stopId: string; distance: number }[] {
    return Array.from({ length: count }, (_, i) => ({
      stopId: this.stopIds[this.stops[first + i]!]!, distance: this.distances[first + i]!,
    }));
  }

  /** Distance of the stop with this sequence number, or null. */
  stopDistance({ first, count }: Trip, sequence: number): number | null {
    const i = this.sequences.subarray(first, first + count).indexOf(sequence);
    return i < 0 ? null : this.distances[first + i]!;
  }
}

export interface RailTrip {
  id: string;
  routeId: string;
  serviceId: string;
  headsign: string;
  direction: string;
  shapeId: string;
  stops: { time: number; distance: number; stopId: string }[];
}

export interface Stop {
  name: string;
  /** The number riders see on the sign. */
  code: string;
  lat: number;
  lon: number;
  parent: string;
}

export interface Calendar {
  weekly: Map<string, { start: string; end: string; days: boolean[] }>;
  added: Map<string, Set<string>>;
  removed: Map<string, Set<string>>;
}

export interface StaticData {
  routes: Map<string, Route>;
  trips: Map<string, Trip>;
  /** The trip that a row of stopTimes belongs to. */
  tripOfRow: (row: number) => Trip | undefined;
  stopTimes: StopTimes;
  stops: Map<string, Stop>;
  railTrips: RailTrip[];
  shapes: Map<string, Shape>;
  calendar: Calendar;
}

const DAY_COLUMNS = [
  'sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday',
];

/** SkyTrain is type 1 and West Coast Express type 2. */
const isRail = (type: number) => type === 1 || type === 2;

export function parseGtfsTime(value: string): number {
  const [h = 0, m = 0, s = 0] = value.trim().split(':').map(Number);
  return h * 3600 + m * 60 + s;
}

/** Finds a row's trip by halving, as trips are stored in row order. */
export function tripFinder(inRowOrder: Trip[]) {
  return (row: number): Trip | undefined => {
    let lo = 0;
    let hi = inRowOrder.length;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (inRowOrder[mid]!.first <= row) lo = mid;
      else hi = mid;
    }
    const trip = inRowOrder[lo];
    return trip && row >= trip.first && row < trip.first + trip.count ? trip : undefined;
  };
}

export async function parseStatic(zipPath: string): Promise<StaticData> {
  const inRowOrder: Trip[] = [];
  // Keeps one copy of texts that thousands of trips repeat.
  const texts = new Map<string, string>();
  const shared = (text: string) => {
    if (!texts.has(text)) texts.set(text, text);
    return texts.get(text)!;
  };
  const data: StaticData = {
    routes: new Map(),
    trips: new Map(),
    tripOfRow: tripFinder(inRowOrder),
    stopTimes: new StopTimes(),
    stops: new Map(),
    railTrips: [],
    shapes: new Map(),
    calendar: { weekly: new Map(), added: new Map(), removed: new Map() },
  };
  const rail = new Map<string, RailTrip>();
  let current: Trip | undefined;
  let currentId = '';
  const addDate = (map: Map<string, Set<string>>, row: Row) => {
    const date = row('date');
    if (!map.has(date)) map.set(date, new Set());
    map.get(date)!.add(row('service_id'));
  };

  await readZipTables(zipPath, {
    'routes.txt': (row) => {
      const id = row('route_id');
      data.routes.set(id, {
        id,
        // TransLink pads its numbers ("099"); riders don't.
        shortName: row('route_short_name').replace(/^0+(?=\d)/, ''),
        longName: row('route_long_name'),
        color: `#${row('route_color') || '666666'}`,
        type: Number(row('route_type')),
      });
    },
    'stops.txt': (row) => {
      data.stops.set(row('stop_id'), {
        name: row('stop_name'),
        code: row('stop_code'),
        lat: Number(row('stop_lat')),
        lon: Number(row('stop_lon')),
        parent: row('parent_station'),
      });
    },
    'calendar.txt': (row) => {
      data.calendar.weekly.set(row('service_id'), {
        start: row('start_date'),
        end: row('end_date'),
        days: DAY_COLUMNS.map((d) => row(d) === '1'),
      });
    },
    'calendar_dates.txt': (row) =>
      addDate(row('exception_type') === '1' ? data.calendar.added : data.calendar.removed, row),
    'trips.txt': (row) => {
      const id = row('trip_id');
      const routeId = row('route_id');
      const headsign = row('trip_headsign');
      const shapeId = row('shape_id');
      data.trips.set(id, {
        id, routeId: shared(routeId), serviceId: shared(row('service_id')), headsign: shared(headsign), shapeId: shared(shapeId),
        first: 0, count: 0,
      });
      if (!isRail(data.routes.get(routeId)?.type ?? -1)) return;
      rail.set(id, {
        id, routeId, headsign, shapeId,
        serviceId: row('service_id'),
        direction: row('direction_id'),
        stops: [],
      });
    },
    'stop_times.txt': (row) => {
      const id = row('trip_id');
      const time = parseGtfsTime(row('departure_time'));
      const distance = Number(row('shape_dist_traveled')) || 0;
      // Rows arrive grouped by trip and in stop order, in both agencies' files.
      if (id !== currentId) {
        currentId = id;
        current = data.trips.get(id);
        if (current) {
          Object.assign(current, { first: data.stopTimes.length, count: 0 });
          inRowOrder.push(current);
        }
      }
      if (!current) return;
      current.count++;
      data.stopTimes.push(time, distance, Number(row('stop_sequence')), row('stop_id'));
      rail.get(id)?.stops.push({ time, distance, stopId: row('stop_id') });
    },
    'shapes.txt': (row) => {
      const id = row('shape_id');
      let shape = data.shapes.get(id);
      if (!shape) data.shapes.set(id, (shape = { lons: [], lats: [], distances: [] }));
      shape.lons.push(Number(row('shape_pt_lon')));
      shape.lats.push(Number(row('shape_pt_lat')));
      shape.distances.push(Number(row('shape_dist_traveled')) || 0);
    },
  });

  data.railTrips = [...rail.values()].filter((t) => t.stops.length > 1);
  for (const trip of data.railTrips) trip.stops.sort((a, b) => a.time - b.time);
  return data;
}

const REFRESH_MS = 24 * 3600 * 1000;

/** Keeps one agency's timetable on disk and in memory, refreshed daily. */
export class StaticFeed {
  data: StaticData | null = null;
  error: string | null = null;
  private readonly file: string;

  constructor(private readonly name: string, private readonly url: string) {
    this.file = path.join(config.cacheDir, `${name}.zip`);
  }

  async start(): Promise<void> {
    await this.refresh();
    // Retry hourly: refresh() only downloads once the cached copy is a day old.
    setInterval(() => void this.refresh(), 3600 * 1000).unref();
  }

  private async refresh(): Promise<void> {
    const age = await stat(this.file).then((s) => Date.now() - s.mtimeMs, () => Infinity);
    let downloaded = false;
    if (age > REFRESH_MS) {
      try {
        await this.download();
        downloaded = true;
      } catch (err) {
        console.warn(`[${this.name}] timetable download failed: ${(err as Error).message}`);
      }
    }
    if (this.data && !downloaded) return;
    try {
      const started = Date.now();
      this.data = await parseStatic(this.file);
      this.error = null;
      console.log(
        `[${this.name}] timetable loaded in ${Date.now() - started} ms: ` +
          `${this.data.routes.size} routes, ${this.data.railTrips.length} rail trips`,
      );
    } catch (err) {
      this.error = 'Timetable could not be loaded. The server retries every hour.';
      console.error(`[${this.name}] ${(err as Error).message}`);
      await rm(this.file, { force: true });
    }
  }

  private async download(): Promise<void> {
    await mkdir(config.cacheDir, { recursive: true });
    const res = await fetch(this.url, { signal: AbortSignal.timeout(180_000) });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const tmp = `${this.file}.tmp`;
    await pipeline(Readable.fromWeb(res.body as ReadableStream), createWriteStream(tmp));
    await rename(tmp, this.file);
  }
}
