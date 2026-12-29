import { useEffect, useState } from 'react';
import type { Position } from './nearby.ts';

/** Follows the user's position while `active`; the browser asks permission first. */
export function useLocation(active: boolean): { position: Position | null; problem: string | null } {
  const [position, setPosition] = useState<Position | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!active) return;
    setProblem(null);
    if (!navigator.geolocation) {
      setProblem("This browser can't share your location.");
      return;
    }
    const watch = navigator.geolocation.watchPosition(
      ({ coords }) => {
        setPosition({ lon: coords.longitude, lat: coords.latitude });
        setProblem(null);
      },
      (error) => setProblem(error.code === error.PERMISSION_DENIED
        ? 'Location is blocked. Allow it for this site in your browser settings, then try again.'
        : "Your location can't be found right now."),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 },
    );
    return () => {
      navigator.geolocation.clearWatch(watch);
      setPosition(null);
    };
  }, [active]);
  return { position, problem };
}
