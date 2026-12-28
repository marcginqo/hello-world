export type BusSystem = 'translink' | 'bctransit';

export interface Bus {
  id: string;
  system: BusSystem;
  /** Short route name as riders know it ("99", "R4", "66"); empty if unknown. */
  route: string;
  routeName: string;
  headsign: string;
  lat: number;
  lon: number;
  bearing: number | null;
  speedKmh: number | null;
  nextStop: string | null;
  occupancy: string | null;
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
  buses: Bus[];
  sources: Record<BusSystem, SourceStatus>;
}

export interface Train {
  id: string;
  lineId: string;
  headsign: string;
  lat: number;
  lon: number;
  bearing: number;
  nextStation: string;
  /** Epoch seconds. */
  nextArrival: number;
}

export interface LineStatus {
  id: string;
  name: string;
  color: string;
  running: number;
  /** Epoch seconds of the next scheduled departure from a first station. */
  nextDeparture: number | null;
}

export interface TrainsResponse {
  ready: boolean;
  message: string | null;
  trains: Train[];
  lines: LineStatus[];
}

export interface NetworkResponse {
  tracks: { lineId: string; color: string; coordinates: [number, number][] }[];
  stations: { name: string; lineIds: string[]; lat: number; lon: number }[];
}
