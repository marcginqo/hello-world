import type { Bus, LineStatus, Train } from '../shared/types.ts';
import { formatPacificTime } from '../shared/time.ts';
import { type CameraMode, CAMERAS } from './camera.ts';
import { busTitle, delayText } from './popup.ts';
import { lineColor, SYSTEM_COLORS, SYSTEM_NAMES } from './systems.ts';

interface Props {
  vehicle: Bus | Train;
  line: LineStatus | undefined;
  speed: number;
  camera: CameraMode;
  onCamera: (mode: CameraMode) => void;
  onLeave: () => void;
}

export function RideCard({ vehicle, line, speed, camera, onCamera, onLeave }: Props) {
  const bus = 'system' in vehicle ? vehicle : null;
  const train = 'lineId' in vehicle ? vehicle : null;
  const late = bus && delayText(bus.delay);
  return (
    <>
      <section className="ride-top" aria-label="Riding along">
        <span className="plate" style={{ background: bus ? SYSTEM_COLORS[bus.system] : lineColor(line?.color ?? '#999999') }}>
          {bus ? bus.route || 'Bus' : line?.kind === 'commuter' ? 'WCE' : (line?.name.replace(' Line', '') ?? 'Train')}
        </span>
        <div>
          <h1>{bus ? busTitle(bus) : `To ${vehicle.headsign}`}</h1>
          <p>{bus ? [late, SYSTEM_NAMES[bus.system]].filter(Boolean).join(', ') : 'Estimated from the timetable'}</p>
        </div>
        <button type="button" onClick={onLeave}>Get off</button>
      </section>
      <p className="speed"><strong>{speed}</strong> km/h, estimated</p>
      <section className="ride-bottom" aria-label="Ride controls">
        <p>
          {bus?.nextStop && <>Next stop <strong>{bus.nextStop}</strong></>}
          {train && <>Next station <strong>{train.nextStation}</strong> at {formatPacificTime(train.nextArrival)}</>}
        </p>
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
