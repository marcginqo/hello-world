import { formatPacificTime } from '../shared/time.ts';
import type { LineStatus, ServiceAlert } from '../shared/types.ts';
import { dateText } from './describe.ts';
import { busColor, busKind, lineColor, textOn } from './systems.ts';
import type { Theme } from './theme.ts';

const PLATES = 8;

export function AlertIcon() {
  return (
    <svg className="alert-icon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <rect x="2" y="2" width="20" height="20" rx="6" fill="var(--alert-icon)" />
      <path d="M12 6.5v7M12 17v.1" stroke="var(--panel)" strokeWidth="2.8" strokeLinecap="round" />
    </svg>
  );
}

interface Props {
  alerts: ServiceAlert[];
  lines: LineStatus[];
  theme: Theme;
  /** Leave out the routes where the card is already about one. */
  plates?: boolean;
}

/** Alerts that open to show the whole message. */
export function AlertList({ alerts, lines, theme, plates = false }: Props) {
  return (
    <ul className="alerts">
      {alerts.map((alert) => (
        <li key={alert.id}>
          <details>
            <summary>
              <AlertIcon />
              <span>
                {alert.effect && !alert.title.toLowerCase().includes(alert.effect.toLowerCase()) && <strong>{alert.effect}. </strong>}
                {alert.title}
                {plates && alert.places.length > 0 && (
                  <span className="alert-place">
                    {alert.places.slice(0, 2).join(', ')}{alert.places.length > 2 && ` and ${alert.places.length - 2} more`}
                  </span>
                )}
                {plates && alert.routes.length > 0 && (
                  <span className="alert-routes">
                    {alert.routes.slice(0, PLATES).map(({ route, lineId }) => {
                      const line = lines.find((l) => l.id === lineId);
                      const color = lineId ? lineColor(line?.color, theme) : busColor(busKind({ system: alert.system, route }), theme);
                      return (
                        <span key={route + lineId} className="plate" style={{ background: color, color: textOn(color) }}>
                          {lineId ? (line?.name.replace(' Line', '') ?? 'Train') : route}
                        </span>
                      );
                    })}
                    {alert.routes.length > PLATES && ` and ${alert.routes.length - PLATES} more`}
                  </span>
                )}
              </span>
            </summary>
            {alert.detail && <p className="alert-detail">{alert.detail}</p>}
            {alert.until && <p>Until {dateText(alert.until)}, {formatPacificTime(alert.until)}</p>}
            {!alert.detail && !alert.until && <p>No further details were given.</p>}
          </details>
        </li>
      ))}
    </ul>
  );
}
