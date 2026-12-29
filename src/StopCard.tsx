import type { LineStatus, StopResponse } from '../shared/types.ts';
import { Arrivals, TimesNote } from './Arrivals.tsx';
import { Star } from './Star.tsx';
import type { Theme } from './theme.ts';
import { usePolling } from './usePolling.ts';
import { CloseButton } from './VehicleCard.tsx';

interface Props {
  id: string;
  lines: LineStatus[];
  theme: Theme;
  favourite: boolean;
  onFavourite: (stop: { id: string; name: string }) => void;
  onClose: () => void;
}

/** What comes next at the stop or station that was tapped. */
export function StopCard({ id, lines, theme, favourite, onFavourite, onClose }: Props) {
  const { data: stop, failed } = usePolling<StopResponse>(`/api/stop?id=${encodeURIComponent(id)}`, 15);
  return (
    <section className="vehicle-card" aria-label="Stop">
      <header>
        <h1>{stop?.name ?? (failed ? 'Stop times are unavailable' : 'Loading…')}</h1>
        {stop && (
          <button
            type="button" className="star" aria-pressed={favourite} aria-label="Favourite"
            onClick={() => onFavourite({ id, name: stop.name })}
          >
            <Star filled={favourite} />
          </button>
        )}
        <CloseButton onClose={onClose} />
      </header>
      {stop?.code && <p>Stop {stop.code}</p>}
      {stop && stop.groups.length === 0 && <p>Nothing scheduled here in the next 24 hours.</p>}
      {stop && stop.groups.length > 0 && (
        <>
          <Arrivals groups={stop.groups} now={stop.now} lines={lines} theme={theme} />
          <TimesNote stops={[stop]} />
        </>
      )}
    </section>
  );
}
