import type { LineStatus, StopResponse } from '../shared/types.ts';
import { arrivalText } from './describe.ts';
import { busColor, busKind, lineColor, textOn } from './systems.ts';
import type { Theme } from './theme.ts';

interface Props {
  groups: StopResponse['groups'];
  now: number;
  lines: LineStatus[];
  theme: Theme;
}

/** The next two arrivals of each route at one stop. */
export function Arrivals({ groups, now, lines, theme }: Props) {
  return (
    <ul className="arrivals" aria-label="Next arrivals">
      {groups.map(({ system, route, lineId, headsign, arrivals }) => {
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
                  {arrivalText(time, now)}{live && <span className="hidden">, live</span>}
                </span>
              ))}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Says where the times come from. */
export function TimesNote({ stops }: { stops: Pick<StopResponse, 'groups'>[] }) {
  return (
    <p className="small">
      {stops.some((s) => s.groups.some((g) => g.arrivals.some((a) => a.live)))
        ? <><span className="live">Live from GPS.</span> Other times are from the timetable.</>
        : 'Times from the timetable.'}
    </p>
  );
}
