import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import { config } from './config.ts';
import { readZipTables, type Row } from './csv.ts';

export interface Route {
  id: string;
  shortName: string;
  longName: string;
  color: string;
  type: number;
}

export interface Shape {
  coordinates: [number, number][];
  /** Distance along the shape at each point, in the feed's own unit. */
  distances: number[];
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
  headsigns: Map<string, string>;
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

export async function parseStatic(zipPath: string): Promise<StaticData> {
  const data: StaticData = {
    routes: new Map(),
    headsigns: new Map(),
    stops: new Map(),
    railTrips: [],
    shapes: new Map(),
    calendar: { weekly: new Map(), added: new Map(), removed: new Map() },
  };
  const rail = new Map<string, RailTrip>();
  const railShapes = new Set<string>();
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
      data.headsigns.set(id, headsign);
      if (!isRail(data.routes.get(routeId)?.type ?? -1)) return;
      const shapeId = row('shape_id');
      railShapes.add(shapeId);
      rail.set(id, {
        id, routeId, headsign, shapeId,
        serviceId: row('service_id'),
        direction: row('direction_id'),
        stops: [],
      });
    },
    'stop_times.txt': (row) => {
      if (rail.size === 0) return;
      rail.get(row('trip_id'))?.stops.push({
        time: parseGtfsTime(row('departure_time')),
        distance: Number(row('shape_dist_traveled')) || 0,
        stopId: row('stop_id'),
      });
    },
    'shapes.txt': (row) => {
      const id = row('shape_id');
      if (!railShapes.has(id)) return;
      let shape = data.shapes.get(id);
      if (!shape) data.shapes.set(id, (shape = { coordinates: [], distances: [] }));
      shape.coordinates.push([Number(row('shape_pt_lon')), Number(row('shape_pt_lat'))]);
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
