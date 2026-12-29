import type { LineStatus, StopResponse } from '../shared/types.ts';
import { arrivalText } from './describe.ts';
import { busColor, busKind, lineColor, textOn } from './systems.ts';
import type { Theme } from './theme.ts';
import { usePolling } from './usePolling.ts';
import { CloseButton } from './VehicleCard.tsx';

/** What comes next at the stop or station that was tapped. */
export function StopCard({ id, lines, theme, onClose }: { id: string; lines: LineStatus[]; theme: Theme; onClose: () => void }) {
  const { data: stop, failed } = usePolling<StopResponse>(`/api/stop?id=${encodeURIComponent(id)}`, 15);
  return (
    <section className="vehicle-card" aria-label="Stop">
      <header>
        <h1>{stop?.name ?? (failed ? 'Stop times are unavailable' : 'Loading…')}</h1>
        <CloseButton onClose={onClose} />
      </header>
      {stop?.code && <p>Stop {stop.code}</p>}
      {stop && stop.groups.length === 0 && <p>Nothing scheduled here in the next 24 hours.</p>}
      {stop && stop.groups.length > 0 && (
        <>
          <ul className="arrivals" aria-label="Next arrivals" tabIndex={0}>
            {stop.groups.map(({ system, route, lineId, headsign, arrivals }) => {
              const line = lines.find((l) => l.id === lineId);
              const color = system ? busColor(busKind({ system, route }), theme) : lineColor(line?.color, theme);
              return (
                <li key={`${route}|${lineId}|${headsign}`}>
                  <span className="plate" style={{ background: color, color: textOn(color) }}>
                    {system ? route || 'Bus' : line?.kind === 'commuter' ? 'WCE' : (line?.name.replace(' Line', '') ?? 'Train')}
                  </span>
                  <span className="headsign">{system ? headsign : `To ${headsign}`}</span>
                  <span className="times">
                    {arrivals.map(({ time, live }, i) => (
                      <span key={i} className={live ? 'live' : undefined}>
                        {arrivalText(time, stop.now)}{live && <span className="hidden">, live</span>}
                      </span>
                    ))}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="small">
            {stop.groups.some((g) => g.arrivals.some((a) => a.live))
              ? <><span className="live">Live from GPS.</span> Other times are from the timetable.</>
              : 'Times from the timetable.'}
          </p>
        </>
      )}
    </section>
  );
}
