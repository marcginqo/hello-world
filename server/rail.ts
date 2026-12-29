import type { LineStatus, NetworkResponse, StopResponse, Train, TripResponse } from '../shared/types.ts';
import { serviceDate, serviceDayStart } from '../shared/time.ts';
import { type Call, groupCalls } from './arrivals.ts';
import { locate, pathWithTail, shapeCoordinates, type Schedule } from './motion.ts';
import { type Calendar, FERRY, isRail, type RailTrip, type StaticData } from './static.ts';

export function runsOn(calendar: Calendar, serviceId: string, date: string): boolean {
  if (calendar.added.get(date)?.has(serviceId)) return true;
  if (calendar.removed.get(date)?.has(serviceId)) return false;
  const weekly = calendar.weekly.get(serviceId);
  if (!weekly || date < weekly.start || date > weekly.end) return false;
  const weekday = new Date(
    `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T00:00:00Z`,
  ).getUTCDay();
  return weekly.days[weekday] ?? false;
}

const destination = (headsign: string) => headsign.replace(/^.*?\bTo\s+/i, '');

/** Days to look ahead for a train, as West Coast Express rests at weekends. */
const DAYS_AHEAD = 4;

/** How far ahead to send train movement; browsers ask again well before it runs out. */
const AHEAD = 60;
/** Track already covered, for the rear carriages. */
const TAIL = 15;
/** A SeaBus lies at its dock this long before it sails. */
const BOARDING = 3 * 60;
/** Positions are of the bow, so with its stern at the dock a SeaBus starts this many kilometres along. */
const HULL = 0.045;
/** TransLink draws the crossing on through this terminal; its dock is this many kilometres from the end of the line. */
const DOCK: Record<string, number> = { Waterfront: 0.15 };

export class RailTimetable {
  private readonly byDate = new Map<string, RailTrip[]>();
  private readonly schedules = new WeakMap<RailTrip, Schedule>();

  constructor(private readonly data: StaticData) {
    this.stopIds = new Set(data.railTrips.flatMap((t) => t.stops.map((s) => s.stopId)));
  }

  private tripsOn(date: string): RailTrip[] {
    let trips = this.byDate.get(date);
    if (!trips) {
      trips = this.data.railTrips.filter((t) => runsOn(this.data.calendar, t.serviceId, date));
      if (this.byDate.size > 20) this.byDate.clear();
      this.byDate.set(date, trips);
    }
    return trips;
  }

  private isFerry(trip: RailTrip): boolean {
    return this.data.routes.get(trip.routeId)?.type === FERRY;
  }

  private schedule(trip: RailTrip): Schedule {
    let schedule = this.schedules.get(trip);
    if (!schedule) {
      schedule = { times: trip.stops.map((s) => s.time), distances: trip.stops.map((s) => s.distance) };
      if (this.isFerry(trip)) {
        const { distances } = schedule;
        const inland = (stop: RailTrip['stops'][number]) => DOCK[this.stationName(stop.stopId)] ?? 0;
        distances[0]! += inland(trip.stops[0]!) + HULL;
        distances[distances.length - 1]! -= inland(trip.stops.at(-1)!);
      }
      this.schedules.set(trip, schedule);
    }
    return schedule;
  }

  /** When the boat for this sailing is at its dock: once the one that sailed in before it has arrived. */
  private docksAt({ stops: [first], routeId }: RailTrip, date: string): number {
    const dock = this.stationName(first!.stopId);
    const arrivals = this.tripsOn(date)
      .filter((t) => t.routeId === routeId && this.stationName(t.stops.at(-1)!.stopId) === dock)
      .map((t) => t.stops.at(-1)!.time);
    return Math.max(first!.time - BOARDING, ...arrivals.filter((time) => time <= first!.time));
  }

  /** The station a platform, or the station's own entry, belongs to. */
  stationOf(stopId: string): string | null {
    this.stationIds ??= new Set([...this.stopIds].flatMap((id) => [id, this.data.stops.get(id)?.parent || id]));
    return this.stationIds.has(stopId) ? this.stationName(stopId) : null;
  }
  private stationIds: Set<string> | null = null;

  private stationName(stopId: string): string {
    const stop = this.data.stops.get(stopId);
    const parent = stop?.parent ? this.data.stops.get(stop.parent) : undefined;
    return ((parent ?? stop)?.name ?? '')
      .replace(/ @ .*$/, '')
      .replace(/ Station( \w+bound| Unload Only)?$/, '');
  }

  trainsAt(now: number): Train[] {
    const trains: Train[] = [];
    // Trips after midnight belong to the previous service day.
    for (const date of [serviceDate(now, -1), serviceDate(now)]) {
      const seconds = now - serviceDayStart(date);
      for (const trip of this.tripsOn(date)) {
        const { stops } = trip;
        const departs = stops[0]!.time;
        if (seconds < departs - BOARDING || seconds >= stops.at(-1)!.time) continue;
        if (seconds < departs && (!this.isFerry(trip) || seconds < this.docksAt(trip, date))) continue;
        const shape = this.data.shapes.get(trip.shapeId);
        if (!shape) continue;
        const i = stops.findIndex((s) => s.time > seconds);
        const to = stops[i]!;
        const path = pathWithTail(
          shape,
          this.schedule(trip),
          Math.max(seconds, departs),
          Math.min(Math.max(seconds, departs) + AHEAD, stops.at(-1)!.time),
          TAIL,
          Math.max(0, departs - seconds),
        );
        trains.push({
          id: `${date}:${trip.id}`,
          lineId: trip.routeId,
          headsign: destination(trip.headsign),
          ...locate(shape, this.schedule(trip), seconds),
          path,
          nextStation: this.stationName(to.stopId),
          nextArrival: serviceDayStart(date) + to.time,
        });
      }
    }
    return trains;
  }

  /** Route and stops of a train by the id trainsAt gave it. */
  tripOf(id: string): TripResponse | null {
    const [date = '', ...rest] = id.split(':');
    const trip = /^\d{8}$/.test(date) && this.data.railTrips.find((t) => t.id === rest.join(':'));
    if (!trip) return null;
    const shape = this.data.shapes.get(trip.shapeId);
    const start = serviceDayStart(date);
    return {
      coordinates: shape ? shapeCoordinates(shape) : [],
      stops: trip.stops.flatMap(({ stopId, time }) => {
        const stop = this.data.stops.get(stopId);
        return stop ? [{ id: `station:${this.stationName(stopId)}`, name: this.stationName(stopId), lon: stop.lon, lat: stop.lat, time: start + time }] : [];
      }),
    };
  }

  readonly stopIds: ReadonlySet<string>;

  /** The next trains in each direction at a station. */
  station(name: string, now: number): Omit<StopResponse, 'id' | 'now'> | null {
    const platforms = new Set([...this.stopIds].filter((id) => this.stationName(id) === name));
    if (!platforms.size) return null;
    const calls: Call[] = [];
    for (let day = -1; day <= DAYS_AHEAD; day++) {
      const date = serviceDate(now, day);
      const start = serviceDayStart(date);
      for (const trip of this.tripsOn(date)) {
        trip.stops.forEach(({ stopId, time }, i) => {
          if (start + time < now - 60 || !platforms.has(stopId)) return;
          calls.push({
            system: null, route: '', lineId: trip.routeId, headsign: destination(trip.headsign),
            time: start + time, live: false, ends: i === trip.stops.length - 1,
          });
        });
      }
    }
    const { lon, lat } = this.data.stops.get([...platforms][0]!)!;
    return { name, lon, lat, code: null, groups: groupCalls(calls, now, DAYS_AHEAD * 24 * 3600) };
  }

  private lines() {
    return [...this.data.routes.values()]
      .filter((r) => isRail(r.type))
      .sort((a, b) => a.type - b.type || a.longName.localeCompare(b.longName));
  }

  linesAt(now: number, trains: Train[]): LineStatus[] {
    return this.lines().map((route) => ({
      id: route.id,
      name: route.longName,
      kind: route.type === FERRY ? 'ferry' : route.type === 2 ? 'commuter' : 'skytrain',
      color: route.color,
      running: trains.filter((t) => t.lineId === route.id).length,
      nextDeparture: this.nextDeparture(route.id, now),
    }));
  }

  private nextDeparture(routeId: string, now: number): number | null {
    for (let day = -1; day <= 7; day++) {
      const date = serviceDate(now, day);
      const start = serviceDayStart(date);
      let best = Infinity;
      for (const trip of this.tripsOn(date)) {
        const departs = start + trip.stops[0]!.time;
        if (trip.routeId === routeId && departs > now && departs < best) best = departs;
      }
      if (best < Infinity) return best;
    }
    return null;
  }

  network(): NetworkResponse {
    const tracks: NetworkResponse['tracks'] = [];
    const stations = new Map<string, NetworkResponse['stations'][number]>();
    for (const route of this.lines()) {
      const drawn = new Set<string>();
      for (const trip of this.data.railTrips) {
        if (trip.routeId !== route.id) continue;
        if (trip.direction === '0' && !drawn.has(trip.shapeId)) {
          drawn.add(trip.shapeId);
          const shape = this.data.shapes.get(trip.shapeId);
          if (!shape) continue;
          tracks.push({ lineId: route.id, color: route.color, coordinates: shapeCoordinates(shape) });
        }
        for (const { stopId } of trip.stops) {
          const name = this.stationName(stopId);
          const stop = this.data.stops.get(stopId);
          if (!stop) continue;
          const known = stations.get(name);
          if (!known) stations.set(name, { id: `station:${name}`, name, lineIds: [route.id], lat: stop.lat, lon: stop.lon });
          else if (!known.lineIds.includes(route.id)) known.lineIds.push(route.id);
        }
      }
    }
    return { tracks, stations: [...stations.values()] };
  }
}
