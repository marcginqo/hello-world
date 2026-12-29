import { readFile, rename, writeFile } from 'node:fs/promises';
import { deserialize, serialize } from 'node:v8';
import type { Shape } from './motion.ts';
import { railTripsOf, type StaticData, StopTimes, type Trip, tripFinder } from './static.ts';

/** Raise this whenever what is stored changes, so older files are ignored. */
const VERSION = 1;

export interface SnapshotInfo {
  /** When the timetable was last known to be current, in milliseconds. */
  checkedAt: number;
  /** The Last-Modified header of the agency's file, if it sent one. */
  lastModified: string | null;
}

const TEXT_FIELDS = ['routeId', 'serviceId', 'direction', 'headsign', 'shapeId'] as const;
type TextField = (typeof TEXT_FIELDS)[number];

/** Columns instead of objects: a fraction of the size, and quick to read. */
function pack(data: StaticData) {
  const trips = [...data.trips.values()];
  const texts = new Map<string, number>();
  const column = (field: TextField) => Uint32Array.from(trips, (trip) => {
    const text = trip[field];
    if (!texts.has(text)) texts.set(text, texts.size);
    return texts.get(text)!;
  });
  const columns = Object.fromEntries(TEXT_FIELDS.map((f) => [f, column(f)])) as Record<TextField, Uint32Array>;
  const shapes = [...data.shapes];
  const joined = (key: keyof Shape) => Float64Array.from(shapes.flatMap(([, shape]) => shape[key]));
  return {
    routes: data.routes, stops: data.stops, calendar: data.calendar, stopTimes: data.stopTimes.save(),
    trips: {
      ids: trips.map((t) => t.id), columns, texts: [...texts.keys()],
      first: Uint32Array.from(trips, (t) => t.first), count: Uint32Array.from(trips, (t) => t.count),
    },
    shapes: {
      ids: shapes.map(([id]) => id), sizes: shapes.map(([, shape]) => shape.lons.length),
      lons: joined('lons'), lats: joined('lats'), distances: joined('distances'),
    },
  };
}

function unpack({ routes, stops, calendar, stopTimes: saved, trips: t, shapes: s }: ReturnType<typeof pack>): StaticData {
  const trips = new Map<string, Trip>();
  const text = (field: TextField, i: number) => t.texts[t.columns[field][i]!]!;
  t.ids.forEach((id, i) => trips.set(id, {
    id, routeId: text('routeId', i), serviceId: text('serviceId', i), direction: text('direction', i),
    headsign: text('headsign', i), shapeId: text('shapeId', i), first: t.first[i]!, count: t.count[i]!,
  }));
  const shapes = new Map<string, Shape>();
  let from = 0;
  s.ids.forEach((id, i) => {
    const to = from + s.sizes[i]!;
    const part = (all: Float64Array) => Array.from(all.subarray(from, to));
    shapes.set(id, { lons: part(s.lons), lats: part(s.lats), distances: part(s.distances) });
    from = to;
  });
  // What was read still points into the file's 70 MB; copies let go of it.
  const stopTimes = new StopTimes({
    stopIds: saved.stopIds, times: saved.times.slice(), distances: saved.distances.slice(),
    sequences: saved.sequences.slice(), stops: saved.stops.slice(),
  });
  const inRowOrder = [...trips.values()].filter((trip) => trip.count).sort((a, b) => a.first - b.first);
  return {
    routes, stops, calendar, trips, shapes, stopTimes,
    tripOfRow: tripFinder(inRowOrder), railTrips: railTripsOf({ trips, routes, stopTimes }),
  };
}

export async function saveSnapshot(file: string, data: StaticData, info: SnapshotInfo): Promise<void> {
  await writeFile(`${file}.tmp`, serialize({ version: VERSION, info, packed: pack(data) }));
  await rename(`${file}.tmp`, file);
}

/** Null if there is no usable file. */
export async function loadSnapshot(file: string): Promise<{ data: StaticData; info: SnapshotInfo } | null> {
  try {
    const { version, info, packed } = deserialize(await readFile(file));
    return version === VERSION ? { data: unpack(packed), info } : null;
  } catch {
    return null;
  }
}
