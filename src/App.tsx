import { useEffect, useMemo, useRef, useState } from 'react';
import { formatPacificTime } from '../shared/time.ts';
import type {
  Bus, BusesResponse, BusSystem, ClosuresResponse, LineStatus, NetworkResponse, SourceStatus, Train, TrainsResponse,
} from '../shared/types.ts';
import { AREAS, type AreaId } from './areas.ts';
import type { CameraMode } from './camera.ts';
import { ClosureCard } from './ClosureCard.tsx';
import type { FlyControls as Controls } from './fly.ts';
import { FlyControls, type FlyStatus } from './FlyControls.tsx';
import { MapView, type VehicleRef } from './MapView.tsx';
import { RideCard } from './RideCard.tsx';
import { busColor, lineColor, SYSTEM_AREAS, SYSTEM_NAMES } from './systems.ts';
import { type Light, nextChange, useTheme } from './theme.ts';
import { VehicleCard } from './VehicleCard.tsx';
import { usePolling } from './usePolling.ts';
import { useSaved } from './useSaved.ts';
import { useTrip } from './useTrip.ts';
import { busPictureOf, pictureUrl, trainPictureOf, type MarkerStyle } from './vehicles.ts';

const STYLES: Record<MarkerStyle, string> = { '3d': '3D', pictures: 'Pictures', dots: 'Dots' };

const LIGHTS: Record<Light, string> = { auto: 'Follow sun', day: 'Day', night: 'Night' };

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
  const { data: closureData } = usePolling<ClosuresResponse>('/api/closures', 120);
  const network = useNetwork(trainData?.ready ?? false);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [area, setArea] = useState<{ id: AreaId }>({ id: 'vancouver' });
  const [markers, setMarkers] = useSaved<MarkerStyle>('vehicle-style', STYLES, '3d');
  const [light, setLight] = useSaved<Light>('light', LIGHTS, 'auto');
  const theme = useTheme(light);
  const [selected, setSelected] = useState<VehicleRef | null>(null);
  const [closureId, setClosureId] = useState<string | null>(null);
  const [routeRequest, setRouteRequest] = useState(0);
  const [ride, setRide] = useState<VehicleRef | null>(null);
  const [flying, setFlying] = useState(false);
  const [flyStatus, setFlyStatus] = useState<FlyStatus | null>(null);
  const flyControls = useRef<Controls>({ forward: 0, turn: 0, climb: 0 });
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
  const closures = useMemo(
    () => (hidden.has('closures') ? [] : (closureData?.closures ?? [])),
    [closureData, hidden],
  );
  const lines = useMemo(() => trainData?.lines ?? [], [trainData]);

  const findVehicle = (ref: VehicleRef | null) =>
    ref && (ref.kind === 'bus' ? buses : trains).find((v) => v.id === ref.id);
  const lineOf = (vehicle: Bus | Train) =>
    'lineId' in vehicle ? lines.find((l) => l.id === vehicle.lineId) : undefined;
  const closure = ride ? undefined : closures.find((c) => c.id === closureId);
  const rideVehicle = findVehicle(ride);
  const selectedVehicle = findVehicle(selected);
  const trip = useTrip(rideVehicle ?? selectedVehicle);
  const startRide = (vehicle: VehicleRef | null) => {
    setRide(vehicle);
    setSelected(null);
    setFlying(false);
  };

  // Let go of a vehicle that has left the map.
  const gone = selected !== null && !selectedVehicle;
  useEffect(() => {
    if (gone) setSelected(null);
  }, [gone]);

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
    <main className={ride || flying ? 'immersed' : undefined}>
      <MapView buses={buses} trains={trains} lines={lines} hiddenLines={hidden} network={network} area={area} markers={markers} theme={theme}
        ride={ride} camera={camera} rideRequest={rideRequest}
        flying={flying} flyControls={flyControls} onFlyStatus={setFlyStatus}
        selected={selected} trip={trip} routeRequest={routeRequest}
        onSelect={(vehicle) => {
          setSelected(vehicle);
          if (vehicle && window.innerWidth <= 720) setOpen(false);
        }}
        closures={closures}
        onSelectClosure={(id) => {
          setClosureId(id);
          if (id && window.innerWidth <= 720) setOpen(false);
        }}
        onRide={startRide}
        onRideSpeed={setSpeed}
        onNothingToRide={() => setNotice('Nothing moving nearby yet. Try again in a minute.')}
        onRideEnded={() => {
          setRide(null);
          setNotice('That trip has ended.');
        }}
      />
      {notice && <p className="notice" role="status">{notice}</p>}
      {ride && rideVehicle && (
        <RideCard
          vehicle={rideVehicle} line={lineOf(rideVehicle)} trip={trip}
          speed={speed} theme={theme} camera={camera} onCamera={setCamera} onLeave={() => setRide(null)}
        />
      )}
      {flying && <FlyControls controls={flyControls} status={flyStatus} onLeave={() => setFlying(false)} />}
      {selected && selectedVehicle && !ride && (
        <VehicleCard
          key={selected.id} vehicle={selectedVehicle} line={lineOf(selectedVehicle)} trip={trip} theme={theme}
          onRide={() => startRide(selected)} onClose={() => setSelected(null)}
          onRoute={flying ? undefined : () => setRouteRequest((n) => n + 1)}
        />
      )}
      {closure && !selectedVehicle && <ClosureCard closure={closure} onClose={() => setClosureId(null)} />}
      {!ride && !flying && !selectedVehicle && !closure && (
        <div className="actions">
          <button type="button" className="primary ride-button" onClick={() => setRideRequest((n) => n + 1)}>
            Ride along
          </button>
          <button
            type="button" className="primary fly-button"
            onClick={() => {
              setFlyStatus(null);
              setSelected(null);
              setClosureId(null);
              setFlying(true);
            }}
          >
            Fly
          </button>
        </div>
      )}
      <section className="panel" aria-label="Vehicles shown" hidden={ride !== null || flying}>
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
            <fieldset className="switch segments">
              <legend>Light</legend>
              {(Object.keys(LIGHTS) as Light[]).map((option) => (
                <label key={option}>
                  <input
                    type="radio" name="light" value={option}
                    checked={light === option} onChange={() => setLight(option)}
                  />
                  <span>{LIGHTS[option]}</span>
                </label>
              ))}
            </fieldset>
            {light === 'auto' && (
              <p className="note">
                {theme === 'day' ? 'Sunset' : 'Sunrise'} in Vancouver is at {formatPacificTime(nextChange(Date.now()) / 1000)}
              </p>
            )}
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
                        ? <span className="dot" style={{ background: busColor(system, theme) }} />
                        : <img className="picture" src={pictureUrl(busPictureOf(system, theme))} alt="" />}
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
                      ? <span className="ring" style={{ borderColor: lineColor(line.color, theme) }} />
                      : <img className="picture" src={pictureUrl(trainPictureOf(line, theme))} alt="" />}
                    <span className="name">{line.name}</span>
                    <span className="count">{line.running}</span>
                  </label>
                  {lineNote(line) && <p className="note">{lineNote(line)}</p>}
                </li>
              ))}
            </ul>
            <h2>Roads</h2>
            <ul>
              <li>
                <label>
                  <input type="checkbox" checked={!hidden.has('closures')} onChange={() => toggle('closures')} />
                  <span className="sign closed" />
                  <span className="name">Closures and delays</span>
                  <span className="count">{closureData?.closures.length ?? ''}</span>
                </label>
                <p className="note">
                  {closureData && !closureData.ok
                    ? 'DriveBC is not responding. Retrying.'
                    : 'Highways and major bridges, from DriveBC. City streets are not included.'}
                </p>
              </li>
            </ul>
            <footer>
              Route and arrival data used in this product or service is provided by permission of
              TransLink. TransLink assumes no responsibility for the accuracy or currency of the Data
              used in this product or service. Fraser Valley data source: BC Transit.
              Road closures contain information licensed under the Open Government Licence – British Columbia.
            </footer>
          </div>
        )}
      </section>
    </main>
  );
}
