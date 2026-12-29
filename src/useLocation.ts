import { useEffect, useState } from 'react';
import type { Position } from './nearby.ts';

export interface UserLocation {
  position: Position | null;
  problem: string | null;
}

/** Follows the user while `active`; the browser asks permission first. `precise` takes GPS, and so more battery. */
export function useLocation(active: boolean, precise: boolean): UserLocation {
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
      { enableHighAccuracy: precise, timeout: 15_000, maximumAge: precise ? 30_000 : 120_000 },
    );
    return () => navigator.geolocation.clearWatch(watch);
  }, [active, precise]);
  useEffect(() => {
    if (!active) setPosition(null);
  }, [active]);
  return { position, problem };
}
