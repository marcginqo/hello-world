import type { LineStatus, ServiceAlert, StopResponse } from '../shared/types.ts';
import { AlertIcon } from './AlertList.tsx';
import { alertsAtStop } from './alerts.ts';
import { Arrivals, TimesNote } from './Arrivals.tsx';
import { distanceText, metresApart, type Position } from './nearby.ts';
import { Star } from './Star.tsx';
import type { Theme } from './theme.ts';
import type { Favourite } from './useFavourites.ts';
import type { StopListKind, StopListState } from './useStopList.ts';
import { CloseButton } from './VehicleCard.tsx';

interface Props {
  kind: StopListKind;
  list: StopListState;
  position: Position | null;
  favourites: Favourite[];
  lines: LineStatus[];
  theme: Theme;
  alerts: ServiceAlert[];
  onStop: (stop: StopResponse) => void;
  onFavourite: (stop: Favourite) => void;
  onClose: () => void;
}

/** Room for the busiest routes; tapping the stop shows the rest. */
const ROUTES_SHOWN = 4;

export function StopsCard({ kind, list, position, favourites, lines, theme, alerts, onStop, onFavourite, onClose }: Props) {
  const { stops, now, message, complete } = list;
  const isFavourite = (id: string) => favourites.some((f) => f.id === id);
  const gone = kind === 'favourites' && complete ? favourites.filter((f) => !stops.some((s) => s.id === f.id)) : [];
  const star = ({ id, name }: Favourite) => (
    <button type="button" className="star" aria-pressed={isFavourite(id)} aria-label={`Favourite: ${name}`} onClick={() => onFavourite({ id, name })}>
      <Star filled={isFavourite(id)} />
    </button>
  );
  /** Only what concerns the stop itself; its own card has the rest. */
  const warning = (stop: StopResponse) => {
    const [first, ...others] = alertsAtStop(alerts, stop.id);
    return first && (
      <button type="button" className="stop-alert" onClick={() => onStop(stop)}>
        <AlertIcon /><span>{others.length ? `${others.length + 1} alerts at this stop` : first.title}</span>
      </button>
    );
  };
  return (
    <section className="vehicle-card" aria-label={kind === 'near' ? 'Stops near me' : 'Favourite stops'}>
      <header>
        <h1>{kind === 'near' ? 'Near me' : 'Favourite stops'}</h1>
        <CloseButton onClose={onClose} />
      </header>
      {message && gone.length === 0 && <p role="status">{message}</p>}
      {kind === 'favourites' && favourites.length === 0 && <p>Tap the star on a stop to keep it here.</p>}
      <ul className="stop-list" tabIndex={0} aria-label="Stops">
        {stops.map((stop) => (
          <li key={stop.id}>
            <div className="stop-head">
              <button type="button" onClick={() => onStop(stop)}>{stop.name}</button>
              {kind === 'near' && position && <span>{distanceText(metresApart(position, stop))}</span>}
              {star(stop)}
            </div>
            {warning(stop)}
            {stop.groups.length
              ? <Arrivals groups={stop.groups.slice(0, ROUTES_SHOWN)} now={now} lines={lines} theme={theme} />
              : <p>Nothing scheduled in the next 24 hours.</p>}
            {stop.groups.length > ROUTES_SHOWN && (
              <button type="button" className="more" onClick={() => onStop(stop)}>{stop.groups.length - ROUTES_SHOWN} more</button>
            )}
          </li>
        ))}
        {gone.map((favourite) => (
          <li key={favourite.id}>
            <div className="stop-head"><span className="gone">{favourite.name}</span>{star(favourite)}</div>
            <p>This stop is no longer in the timetable.</p>
          </li>
        ))}
      </ul>
      {stops.length > 0 && (
        <TimesNote stops={stops} />
      )}
    </section>
  );
}
