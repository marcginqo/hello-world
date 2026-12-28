import { useState } from 'react';
import type { Bus, LineStatus, Train, TripResponse } from '../shared/types.ts';
import { type CameraMode, CAMERAS } from './camera.ts';
import { busTitle, delayOf, delayText, nextStopIndex } from './describe.ts';
import { StopList } from './StopList.tsx';
import { SYSTEM_NAMES } from './systems.ts';
import type { Theme } from './theme.ts';
import { NextStop, Plate, vehicleColor } from './VehicleCard.tsx';

interface Props {
  vehicle: Bus | Train;
  line: LineStatus | undefined;
  trip: TripResponse | null;
  speed: number;
  theme: Theme;
  camera: CameraMode;
  onCamera: (mode: CameraMode) => void;
  onLeave: () => void;
}

export function RideCard({ vehicle, line, trip, speed, theme, camera, onCamera, onLeave }: Props) {
  const [open, setOpen] = useState(false);
  const bus = 'system' in vehicle ? vehicle : null;
  const color = vehicleColor(vehicle, line, theme);
  return (
    <>
      <section className="ride-top" aria-label="Riding along">
        <Plate vehicle={vehicle} line={line} color={color} />
        <div>
          <h1>{bus ? busTitle(bus) : `To ${vehicle.headsign}`}</h1>
          <p>{bus ? [delayText(bus.delay), SYSTEM_NAMES[bus.system]].filter(Boolean).join(', ') : 'Estimated from the timetable'}</p>
        </div>
        <button type="button" onClick={onLeave}>Get off</button>
      </section>
      <p className="speed"><strong>{speed}</strong> km/h, estimated</p>
      <section className="ride-bottom" aria-label="Ride controls">
        {open && trip && (
          <StopList stops={trip.stops} next={nextStopIndex(trip.stops, vehicle, Date.now() / 1000)} delay={delayOf(vehicle)} color={color} />
        )}
        <div className="next-row">
          <p><NextStop vehicle={vehicle} trip={trip} /></p>
          {trip && <button type="button" aria-expanded={open} aria-pressed={open} onClick={() => setOpen(!open)}>Stops</button>}
        </div>
        <fieldset className="segments">
          <legend className="hidden">Camera</legend>
          {(Object.keys(CAMERAS) as CameraMode[]).map((mode) => (
            <label key={mode}>
              <input type="radio" name="camera" checked={camera === mode} onChange={() => onCamera(mode)} />
              <span>{CAMERAS[mode]}</span>
            </label>
          ))}
        </fieldset>
      </section>
    </>
  );
}
