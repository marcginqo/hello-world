import { formatPacificTime } from '../shared/time.ts';
import type { Radar } from './useRadar.ts';
import { CloseButton } from './VehicleCard.tsx';

export function RadarCard({ radar, onClose }: { radar: Radar; onClose: () => void }) {
  const { times, time, playing, failed, setPlaying, show } = radar;
  const minutes = time === null ? 0 : Math.max(0, Math.round((Date.now() / 1000 - time) / 60));
  return (
    <section className="vehicle-card" aria-label="Rain radar">
      <header>
        <h1>Rain radar</h1>
        <CloseButton onClose={onClose} />
      </header>
      {time === null ? (
        <p role="status">{failed ? 'The radar is not available right now. Retrying.' : 'Loading…'}</p>
      ) : (
        <>
          <p><strong>{formatPacificTime(time)}</strong>, {minutes} min ago</p>
          <div className="radar-player">
            <button type="button" className="primary" aria-label={playing ? 'Pause' : 'Play'} onClick={() => setPlaying(!playing)}>
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                <path d={playing ? 'M6 4h4.5v16H6zM13.5 4H18v16h-4.5z' : 'M7 3.5v17L20.5 12z'} fill="currentColor" />
              </svg>
            </button>
            <input
              type="range" aria-label="Time" min={0} max={times.length - 1} value={times.indexOf(time)}
              aria-valuetext={formatPacificTime(time)} onChange={(e) => show(times[Number(e.target.value)]!)}
            />
          </div>
          <p className="radar-legend"><span>Light</span><i /><span>Heavy</span></p>
        </>
      )}
      <p className="small">What fell in the past hour, not a forecast. Source: Environment and Climate Change Canada</p>
    </section>
  );
}
