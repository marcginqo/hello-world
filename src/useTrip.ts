import { useEffect, useState } from 'react';
import type { Bus, Train, TripResponse } from '../shared/types.ts';

/** Route and stops of one vehicle, fetched again when it starts another trip. */
export function useTrip(vehicle: Bus | Train | null | undefined): TripResponse | null {
  const id = vehicle?.id ?? null;
  const key = vehicle && ('tripId' in vehicle ? `${id}|${vehicle.tripId}` : id);
  const [loaded, setLoaded] = useState<{ key: string; trip: TripResponse } | null>(null);
  useEffect(() => {
    if (!id || !key) return;
    const controller = new AbortController();
    fetch(`/api/trip?id=${encodeURIComponent(id)}`, { signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<TripResponse>) : null))
      .then((trip) => trip && !controller.signal.aborted && setLoaded({ key, trip }))
      .catch(() => {}); // Route and stops are extras; the vehicle still shows without them.
    return () => controller.abort();
  }, [id, key]);
  return loaded && loaded.key === key ? loaded.trip : null;
}
