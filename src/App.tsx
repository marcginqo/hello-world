import { useEffect, useMemo, useState } from 'react';
import { formatPacificTime } from '../shared/time.ts';
import type {
  BusesResponse, BusSystem, LineStatus, NetworkResponse, SourceStatus, TrainsResponse,
} from '../shared/types.ts';
import { AREAS, type AreaId } from './areas.ts';
import type { CameraMode } from './camera.ts';
import { MapView, type VehicleRef } from './MapView.tsx';
import { RideCard } from './RideCard.tsx';
import { lineColor, SYSTEM_AREAS, SYSTEM_COLORS, SYSTEM_NAMES } from './systems.ts';
import { usePolling } from './usePolling.ts';
import { busPictureOf, pictureUrl, trainPictureOf, type MarkerStyle } from './vehicles.ts';

const MARKERS_KEY = 'vehicle-style';
const STYLES: Record<MarkerStyle, string> = { '3d': '3D', pictures: 'Pictures', dots: 'Dots' };

function useMarkers() {
  const [markers, setMarkers] = useState<MarkerStyle>(() => {
    try {
      const saved = localStorage.getItem(MARKERS_KEY);
      return saved && saved in STYLES ? (saved as MarkerStyle) : '3d';
    } catch {
      return '3d';
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(MARKERS_KEY, markers);
    } catch {
      // Private browsing can block storage; the choice then lasts for this visit.
    }
  }, [markers]);
  return [markers, setMarkers] as const;
}

const SYSTEMS: BusSystem[] = ['translink', 'bctransit'];

function useNetwork(ready: boolean) {
  const [network, setNetwork] = useState<NetworkResponse | null>(null);
  useEffect(() => {
    if (!ready || network) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = () =>
      fetch('/api/network')
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((n: NetworkResponse) => !cancelled && setNetwork(n))
        .catch(() => !cancelled && (timer = setTimeout(load, 5000)));
    void load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [ready, network]);
  return network;
}

function sourceNote(source: SourceStatus | undefined): string {
  if (!source) return 'Connecting…';
  const updated = source.updatedAt ? `Updated ${formatPacificTime(source.updatedAt)}` : '';
  if (source.state === 'ok') return `${updated}, every ${source.pollSeconds} s`;
  return [source.message, updated].filter(Boolean).join(' ');
}

function lineNote(line: LineStatus): string | null {
  if (line.running > 0) return null;
  if (!line.nextDeparture) return 'No trains scheduled';
  const hours = (line.nextDeparture - Date.now() / 1000) / 3600;
  const day = hours > 20
    ? `${new Date((line.nextDeparture - 7 * 3600) * 1000).toLocaleDateString('en-CA', { weekday: 'short', timeZone: 'UTC' })} `
    : '';
  return `Next train ${day}${formatPacificTime(line.nextDeparture)}`;
}

export function App() {
  const { data: busData, failed: busesFailed } = usePolling<BusesResponse>('/api/buses', 15);
  const { data: trainData, failed: trainsFailed } = usePolling<TrainsResponse>('/api/trains', 20);
  const network = useNetwork(trainData?.ready ?? false);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [area, setArea] = useState<{ id: AreaId }>({ id: 'vancouver' });
  const [markers, setMarkers] = useMarkers();
  const [ride, setRide] = useState<VehicleRef | null>(null);
  const [camera, setCamera] = useState<CameraMode>('behind');
  const [rideRequest, setRideRequest] = useState(0);
  const [speed, setSpeed] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [route, setRoute] = useState('');
  const [open, setOpen] = useState(() => window.innerWidth > 720);

  const query = route.trim().toUpperCase().replace(/^0+(?=\d)/, '');
  const buses = useMemo(
    () =>
      (busData?.buses ?? []).filter(
        (b) => !hidden.has(b.system) && (!query || b.route.toUpperCase() === query),
      ),
    [busData, hidden, query],
  );
  const trains = useMemo(
    () => (trainData?.trains ?? []).filter((t) => !hidden.has(t.lineId)),
    [trainData, hidden],
  );
  const lines = useMemo(() => trainData?.lines ?? [], [trainData]);

  const rideVehicle = ride && (ride.kind === 'bus' ? buses : trains).find((v) => v.id === ride.id);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(timer);
  }, [notice]);

  const toggle = (id: string) =>
    setHidden((previous) => {
      const next = new Set(previous);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const count = (system: BusSystem) => busData?.buses.filter((b) => b.system === system).length ?? 0;

  return (
    <main className={ride ? 'riding' : undefined}>
      <MapView buses={buses} trains={trains} lines={lines} hiddenLines={hidden} network={network} area={area} markers={markers}
        ride={ride} camera={camera} rideRequest={rideRequest}
        onRide={setRide} onRideSpeed={setSpeed}
        onNothingToRide={() => setNotice('Nothing moving nearby yet. Try again in a minute.')}
        onRideEnded={() => {
          setRide(null);
          setNotice('That trip has ended.');
        }}
      />
      {notice && <p className="notice" role="status">{notice}</p>}
      {ride && rideVehicle && (
        <RideCard
          vehicle={rideVehicle} line={'lineId' in rideVehicle ? lines.find((l) => l.id === rideVehicle.lineId) : undefined}
          speed={speed} camera={camera} onCamera={setCamera} onLeave={() => setRide(null)}
        />
      )}
      {!ride && (
        <button type="button" className="primary ride-button" onClick={() => setRideRequest((n) => n + 1)}>
          Ride along
        </button>
      )}
      <section className="panel" aria-label="Vehicles shown" hidden={ride !== null}>
        <header>
          <h1>Transit live</h1>
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Hide' : 'Show'} list
          </button>
        </header>
        <nav aria-label="Go to">
          {(Object.keys(AREAS) as AreaId[]).map((id) => (
            <button key={id} type="button" onClick={() => setArea({ id })}>{AREAS[id].name}</button>
          ))}
        </nav>
        {(busesFailed || trainsFailed) && (
          <p className="alert" role="status">Can't reach the server. Retrying.</p>
        )}
        {open && (
          <div className={markers === 'dots' ? 'panel-body' : 'panel-body with-pictures'}>
            <fieldset className="switch segments">
              <legend>Vehicles</legend>
              {(Object.keys(STYLES) as MarkerStyle[]).map((style) => (
                <label key={style}>
                  <input
                    type="radio" name="markers" value={style}
                    checked={markers === style} onChange={() => setMarkers(style)}
                  />
                  <span>{STYLES[style]}</span>
                </label>
              ))}
            </fieldset>
            <h2>Buses</h2>
            <p className="note">Between GPS reports, buses move along their route at timetable pace.</p>
            <ul>
              {SYSTEMS.map((system) => {
                const source = busData?.sources[system];
                return (
                  <li key={system}>
                    <label>
                      <input type="checkbox" checked={!hidden.has(system)} onChange={() => toggle(system)} />
                      {markers === 'dots'
                        ? <span className="dot" style={{ background: SYSTEM_COLORS[system] }} />
                        : <img className="picture" src={pictureUrl(busPictureOf(system))} alt="" />}
                      <span className="name">{SYSTEM_AREAS[system]}</span>
                      <span className="count">{count(system)}</span>
                    </label>
                    <p className={source && source.state !== 'ok' ? 'note warn' : 'note'}>
                      {SYSTEM_NAMES[system]}. {sourceNote(source)}
                    </p>
                  </li>
                );
              })}
            </ul>
            <label className="search">
              <span>Bus route</span>
              <input
                type="search" value={route} placeholder="99, R4, 66"
                onChange={(e) => setRoute(e.target.value)}
              />
            </label>
            {query && (
              <p className="note" role="status">
                {buses.length === 0 ? `No buses on route ${query} right now` : `${buses.length} on route ${query}`}
              </p>
            )}

            <h2>Trains</h2>
            <p className="note">Estimated from the timetable, so delays don't show.</p>
            {trainData?.message && <p className="note warn">{trainData.message}</p>}
            <ul>
              {lines.map((line) => (
                <li key={line.id}>
                  <label>
                    <input type="checkbox" checked={!hidden.has(line.id)} onChange={() => toggle(line.id)} />
                    {markers === 'dots'
                      ? <span className="ring" style={{ borderColor: lineColor(line.color) }} />
                      : <img className="picture" src={pictureUrl(trainPictureOf(line))} alt="" />}
                    <span className="name">{line.name}</span>
                    <span className="count">{line.running}</span>
                  </label>
                  {lineNote(line) && <p className="note">{lineNote(line)}</p>}
                </li>
              ))}
            </ul>
            <footer>
              Route and arrival data used in this product or service is provided by permission of
              TransLink. TransLink assumes no responsibility for the accuracy or currency of the Data
              used in this product or service. Fraser Valley data source: BC Transit.
            </footer>
          </div>
        )}
      </section>
    </main>
  );
}
