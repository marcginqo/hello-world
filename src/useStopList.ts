import { useMemo } from 'react';
import type { NearResponse, StopResponse, StopsResponse } from '../shared/types.ts';
import { nearestFirst, type Position, rounded, usefulStops } from './nearby.ts';
import type { Favourite } from './useFavourites.ts';
import { useLocation } from './useLocation.ts';
import { usePolling } from './usePolling.ts';

export type StopListKind = 'near' | 'favourites';

/** Stops asked for, before dropping those that add no new route. */
const CANDIDATES = 16;
const SHOWN = 8;

export interface StopListState {
  stops: StopResponse[];
  now: number;
  position: Position | null;
  /** What to say instead of the stops, or null if they are there. */
  message: string | null;
  /** The timetable has been searched, so what is missing no longer exists. */
  complete: boolean;
}

export function useStopList(kind: StopListKind | null, favourites: Favourite[]): StopListState {
  const { position, problem } = useLocation(kind === 'near');
  const at = position && rounded(position);
  const { data: near, failed: nearFailed } = usePolling<NearResponse>(at && `/api/near?lon=${at.lon}&lat=${at.lat}`, 60);
  const ids = kind === 'favourites' ? favourites.map((f) => f.id)
    : position && near ? nearestFirst(near.stops, position).slice(0, CANDIDATES).map((s) => s.id)
    : [];
  // In a fixed order, so walking a few steps doesn't ask for the same stops again.
  const url = ids.length ? `/api/stops?${new URLSearchParams([...ids].sort().map((id) => ['id', id]))}` : null;
  const { data, failed } = usePolling<StopsResponse>(url, 15);

  const key = ids.join('|');
  const stops = useMemo(() => {
    const byId = new Map(data?.stops.map((s) => [s.id, s]));
    const found = key.split('|').flatMap((id) => byId.get(id) ?? []);
    return kind === 'near' ? usefulStops(found, SHOWN) : found;
  }, [data, key, kind]);

  let message: string | null = null;
  if (stops.length === 0) {
    const loading = (kind === 'near' ? near?.loading : false) || data?.loading;
    if (kind === 'near' && problem) message = problem;
    else if (failed || nearFailed) message = "Can't reach the server. Retrying.";
    else if (loading) message = 'The timetable is still loading. This can take a minute.';
    else if (kind === 'near' && !position) message = 'Finding your location…';
    else if (kind === 'near' && near && (near.stops.length === 0 || data)) message = 'No stops with service within 3 km.';
    else if ((url && !data) || (kind === 'near' && !near)) message = 'Loading…';
  }
  return { stops, now: data?.now ?? Date.now() / 1000, position, message, complete: !!data && !data.loading };
}
