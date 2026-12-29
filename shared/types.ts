/**
 * Where a vehicle is expected over the next seconds, flattened to save space:
 * [seconds from `now`, lon, lat, seconds, lon, lat, …]. It starts a little
 * before `now`, so a long vehicle has track to stand on.
 */
export type Path = number[];

export type BusSystem = 'translink' | 'bctransit';

export interface Bus {
  id: string;
  system: BusSystem;
  /** Changes when the bus starts another trip; empty if unknown. */
  tripId: string;
  /** Short route name as riders know it ("99", "R4", "66"); empty if unknown. */
  route: string;
  routeName: string;
  headsign: string;
  /** The last GPS report. */
  lat: number;
  lon: number;
  /** Expected movement along the route since then; empty if it can't be placed on one. */
  path: Path;
  bearing: number | null;
  speedKmh: number | null;
  nextStop: string | null;
  occupancy: string | null;
  /** Seconds behind the timetable at the last report; negative is early. */
  delay: number | null;
  /** Epoch seconds of the GPS report. */
  reportedAt: number;
}

export type SourceState = 'ok' | 'needs_key' | 'stale' | 'error' | 'quota';

export interface SourceStatus {
  state: SourceState;
  message: string | null;
  /** Epoch seconds of the last successful fetch. */
  updatedAt: number | null;
  pollSeconds: number;
}

export interface BusesResponse {
  /** Server time in epoch seconds, which every path counts from. */
  now: number;
  buses: Bus[];
  sources: Record<BusSystem, SourceStatus>;
}

export interface Train {
  id: string;
  lineId: string;
  headsign: string;
  lat: number;
  lon: number;
  path: Path;
  nextStation: string;
  /** Epoch seconds. */
  nextArrival: number;
}

export interface LineStatus {
  id: string;
  name: string;
  kind: 'skytrain' | 'commuter' | 'ferry';
  color: string;
  running: number;
  /** Epoch seconds of the next scheduled departure from a first station. */
  nextDeparture: number | null;
}

export interface TrainsResponse {
  now: number;
  ready: boolean;
  message: string | null;
  trains: Train[];
  lines: LineStatus[];
}

export interface TripStop {
  /** What /api/stop takes. */
  id: string;
  name: string;
  lon: number;
  lat: number;
  /** Timetable time in epoch seconds. */
  time: number;
}

/** The full route and all stops of one vehicle's current trip. */
export interface TripResponse {
  coordinates: [number, number][];
  stops: TripStop[];
}

export interface StopResponse {
  id: string;
  name: string;
  lon: number;
  lat: number;
  /** The number on the bus stop sign. */
  code: string | null;
  now: number;
  /** One per route and destination, soonest first, each with its next two vehicles. */
  groups: {
    /** Null for trains. */
    system: BusSystem | null;
    route: string;
    /** Null for buses. */
    lineId: string | null;
    headsign: string;
    /** `live` is based on the vehicle's GPS, the rest on the timetable. */
    arrivals: { time: number; live: boolean }[];
  }[];
}

/** Several stops at once; ids that no longer exist are left out. */
export interface StopsResponse {
  now: number;
  /** True while a timetable is still loading, so stops may be missing. */
  loading: boolean;
  stops: StopResponse[];
}

export interface NearResponse {
  loading: boolean;
  stops: { id: string; lon: number; lat: number }[];
}

export interface NetworkResponse {
  tracks: { lineId: string; color: string; coordinates: [number, number][] }[];
  stations: { id: string; name: string; lineIds: string[]; lat: number; lon: number }[];
}

export interface Closure {
  id: string;
  /** Closed now, or passable with trouble. */
  kind: 'closed' | 'limited';
  status: string;
  title: string;
  detail: string;
  /** Expected end in epoch seconds. */
  until: number | null;
  lon: number;
  lat: number;
  line: [number, number][] | null;
  /** City closures are drawn as areas (polygons). */
  area: [number, number][][][] | null;
  source: string;
}

export interface ClosuresResponse {
  /** Names of sources that can't be reached. */
  missing: string[];
  closures: Closure[];
}

export interface RadarResponse {
  /** Epoch seconds of each picture, oldest first; /api/radar/<time>.png has it. Empty if there are none. */
  times: number[];
  /** West, south, east, north. */
  bounds: [number, number, number, number];
}

export interface AlertRoute {
  /** Short bus route name; empty for trains. */
  route: string;
  /** Null for buses. */
  lineId: string | null;
  /** The route itself is affected, not just certain stops or trips on it. */
  whole: boolean;
}

export interface ServiceAlert {
  id: string;
  system: BusSystem;
  title: string;
  detail: string;
  /** Epoch seconds. */
  until: number | null;
  routes: AlertRoute[];
  /** Ids as /api/stop takes them. */
  stops: string[];
  /** Set when it is about certain trips only, mostly cancelled ones. */
  trips: string[];
  /** Names of those stops, without repeats. */
  places: string[];
}

export interface AlertsResponse {
  /** Names of agencies whose alerts can't be read. */
  missing: string[];
  alerts: ServiceAlert[];
}

export type Sky =
  | 'sun' | 'moon' | 'partly' | 'partly-night' | 'cloud' | 'rain' | 'snow' | 'storm' | 'fog';

export interface WeatherHour {
  time: number;
  temperature: number;
  sky: Sky;
  /** Chance of rain or snow in percent. */
  chance: number;
}

export interface WeatherPlace {
  id: string;
  name: string;
  lon: number;
  lat: number;
  temperature: number;
  sky: Sky;
  condition: string;
  wind: number | null;
  /** Where and when it was measured; null if the numbers are forecast. */
  measured: { station: string; time: number } | null;
  hours: WeatherHour[];
  warnings: { text: string; url: string | null }[];
}

export interface WeatherResponse {
  /** False if the weather service can't be reached. */
  ok: boolean;
  places: WeatherPlace[];
}
