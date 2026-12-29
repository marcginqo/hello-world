import { useState } from 'react';
import type { Bus, LineStatus, ServiceAlert, Train, TripResponse, TripStop } from '../shared/types.ts';
import { ageText, busTitle, delayOf, delayText, nextStopIndex, untilText } from './describe.ts';
import { AlertList } from './AlertList.tsx';
import { StopList } from './StopList.tsx';
import { busColor, busKind, lineColor, SYSTEM_NAMES, textOn } from './systems.ts';
import type { Theme } from './theme.ts';

interface Props {
  vehicle: Bus | Train;
  line: LineStatus | undefined;
  trip: TripResponse | null;
  theme: Theme;
  alerts: ServiceAlert[];
  onRide: () => void;
  onStop: (stop: TripStop) => void;
  /** Missing while flying, when the pilot has the camera. */
  onRoute?: () => void;
  onClose: () => void;
}

export function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <button type="button" className="close" aria-label="Close" onClick={onClose}>
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path d="M5 5l14 14M19 5L5 19" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    </button>
  );
}

export function Plate({ vehicle, line, color }: Pick<Props, 'vehicle' | 'line'> & { color: string }) {
  return (
    <span className="plate" style={{ background: color, color: textOn(color) }}>
      {'system' in vehicle ? vehicle.route || 'Bus'
        : line?.kind === 'commuter' ? 'WCE' : (line?.name.replace(' Line', '') ?? 'Train')}
    </span>
  );
}

export function NextStop({ vehicle, trip }: Pick<Props, 'vehicle' | 'trip'>) {
  const now = Date.now() / 1000;
  const stop = trip?.stops[nextStopIndex(trip.stops, vehicle, now)];
  const bus = 'system' in vehicle ? vehicle : null;
  const name = stop?.name ?? (bus ? bus.nextStop : (vehicle as Train).nextStation);
  if (!name) return null;
  const known = stop && !(bus && bus.delay === null);
  return (
    <>Next stop <strong>{name}</strong>{known && ` ${untilText(stop.time + delayOf(vehicle) - now)}`}</>
  );
}

export const vehicleColor = (vehicle: Bus | Train, line: LineStatus | undefined, theme: Theme) =>
  'system' in vehicle ? busColor(busKind(vehicle), theme) : lineColor(line?.color, theme);

/** Everything about the vehicle that was tapped. */
export function VehicleCard({ vehicle, line, trip, theme, alerts, onRide, onStop, onRoute, onClose }: Props) {
  const [open, setOpen] = useState(false);
  const bus = 'system' in vehicle ? vehicle : null;
  const late = bus && delayText(bus.delay);
  const color = vehicleColor(vehicle, line, theme);
  const now = Date.now() / 1000;
  return (
    <section className="vehicle-card" aria-label="Selected vehicle">
      <header>
        <Plate vehicle={vehicle} line={line} color={color} />
        <h1>{bus ? busTitle(bus) : `To ${vehicle.headsign}`}</h1>
        <CloseButton onClose={onClose} />
      </header>
      <p>
        {late && <strong className={late.endsWith('late') ? 'late' : undefined}>{late}</strong>}{' '}
        {bus ? SYSTEM_NAMES[bus.system] : `${line?.name ?? 'Train'}, estimated from the timetable`}
      </p>
      <p><NextStop vehicle={vehicle} trip={trip} /></p>
      {bus && (
        <p className="small">
          GPS report {ageText(now - bus.reportedAt)}{bus.occupancy && `. ${bus.occupancy}`}
        </p>
      )}
      {alerts.length > 0 && !open && <AlertList alerts={alerts} lines={[]} theme={theme} />}
      {open && trip && (
        <>
          <StopList stops={trip.stops} next={nextStopIndex(trip.stops, vehicle, now)} delay={delayOf(vehicle)} color={color} onStop={onStop} />
          <p className="small">{bus && bus.delay !== null ? 'Expected times, if the current delay stays the same.' : 'Times from the timetable.'}</p>
        </>
      )}
      <div className="buttons">
        <button type="button" className="primary" onClick={onRide}>Ride along</button>
        {trip && <button type="button" aria-expanded={open} aria-pressed={open} onClick={() => setOpen(!open)}>Stops</button>}
        {trip && onRoute && (
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onRoute();
            }}
          >
            Route
          </button>
        )}
      </div>
    </section>
  );
}
