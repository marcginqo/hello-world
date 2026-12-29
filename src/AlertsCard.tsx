import type { AlertsResponse, LineStatus } from '../shared/types.ts';
import { AlertList } from './AlertList.tsx';
import { sections } from './alerts.ts';
import type { Theme } from './theme.ts';
import { CloseButton } from './VehicleCard.tsx';

interface Props {
  data: AlertsResponse;
  lines: LineStatus[];
  theme: Theme;
  onClose: () => void;
}

export function AlertsCard({ data, lines, theme, onClose }: Props) {
  const { alerts, missing } = data;
  return (
    <section className="vehicle-card" aria-label="Service alerts">
      <header>
        <h1>Service alerts</h1>
        <CloseButton onClose={onClose} />
      </header>
      {missing.length > 0 && <p className="late" role="status">Not available right now: {missing.join(', ')}.</p>}
      {alerts.length === 0 && missing.length === 0 && <p>No alerts right now.</p>}
      {alerts.length > 0 && (
        <div className="alert-sections" tabIndex={0} role="group" aria-label="Alerts">
          {sections(alerts).map((section) => (
            <section key={section.name}>
              <h2>{section.name} <span>{section.alerts.length}</span></h2>
              <AlertList alerts={section.alerts} lines={lines} theme={theme} plates />
            </section>
          ))}
        </div>
      )}
      <p className="small">Source: TransLink and BC Transit. TransLink alerts can be up to 15 minutes old.</p>
    </section>
  );
}
