import type { LineStatus, NetworkResponse, Train } from '../shared/types.ts';
import { serviceDate, serviceDayStart } from '../shared/time.ts';
import type { Calendar, RailTrip, Shape, StaticData } from './static.ts';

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

/** Point and heading at a distance along the track. */
export function locate(shape: Shape, distance: number) {
  const { coordinates, distances } = shape;
  let lo = 0;
  let hi = distances.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (distances[mid]! <= distance) lo = mid;
    else hi = mid;
  }
  const [lon1, lat1] = coordinates[lo]!;
  const [lon2, lat2] = coordinates[hi]!;
  const span = distances[hi]! - distances[lo]!;
  const f = span > 0 ? Math.min(1, Math.max(0, (distance - distances[lo]!) / span)) : 0;
  const east = (lon2 - lon1) * Math.cos((lat1 * Math.PI) / 180);
  return {
    lon: lon1 + (lon2 - lon1) * f,
    lat: lat1 + (lat2 - lat1) * f,
    bearing: ((Math.atan2(east, lat2 - lat1) * 180) / Math.PI + 360) % 360,
  };
}

export class RailTimetable {
  private readonly byDate = new Map<string, RailTrip[]>();

  constructor(private readonly data: StaticData) {}

  private tripsOn(date: string): RailTrip[] {
    let trips = this.byDate.get(date);
    if (!trips) {
      trips = this.data.railTrips.filter((t) => runsOn(this.data.calendar, t.serviceId, date));
      if (this.byDate.size > 20) this.byDate.clear();
      this.byDate.set(date, trips);
    }
    return trips;
  }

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
        if (seconds < stops[0]!.time || seconds >= stops.at(-1)!.time) continue;
        const shape = this.data.shapes.get(trip.shapeId);
        if (!shape) continue;
        const i = stops.findIndex((s) => s.time > seconds);
        const from = stops[i - 1]!;
        const to = stops[i]!;
        const f = (seconds - from.time) / (to.time - from.time);
        trains.push({
          id: `${date}:${trip.id}`,
          lineId: trip.routeId,
          headsign: trip.headsign.replace(/^.*?\bTo\s+/i, ''),
          ...locate(shape, from.distance + (to.distance - from.distance) * f),
          nextStation: this.stationName(to.stopId),
          nextArrival: serviceDayStart(date) + to.time,
        });
      }
    }
    return trains;
  }

  private lines() {
    return [...this.data.routes.values()]
      .filter((r) => r.type === 1 || r.type === 2)
      .sort((a, b) => a.type - b.type || a.longName.localeCompare(b.longName));
  }

  linesAt(now: number, trains: Train[]): LineStatus[] {
    return this.lines().map((route) => ({
      id: route.id,
      name: route.longName,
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
          if (shape) tracks.push({ lineId: route.id, color: route.color, coordinates: shape.coordinates });
        }
        for (const { stopId } of trip.stops) {
          const name = this.stationName(stopId);
          const stop = this.data.stops.get(stopId);
          if (!stop) continue;
          const known = stations.get(name);
          if (!known) stations.set(name, { name, lineIds: [route.id], lat: stop.lat, lon: stop.lon });
          else if (!known.lineIds.includes(route.id)) known.lineIds.push(route.id);
        }
      }
    }
    return { tracks, stations: [...stations.values()] };
  }
}
