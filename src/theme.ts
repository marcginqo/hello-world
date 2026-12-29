import { useEffect, useLayoutEffect, useState } from 'react';

export type Theme = 'day' | 'night';
export type Light = 'auto' | Theme;

/** The sun over Vancouver decides, wherever the viewer is. */
const VANCOUVER = { lat: 49.25, lon: -122.95 };
const RAD = Math.PI / 180;
/** Sun's centre at sunrise and sunset, allowing for its size and refraction. */
const HORIZON = -0.833;

/** Height of the sun above the horizon in degrees (NOAA's low-precision method). */
export function sunAltitude(ms: number, { lat, lon } = VANCOUVER): number {
  const days = ms / 86_400_000 - 10_957.5; // since noon UTC on 1 January 2000
  const anomaly = (357.529 + 0.98560028 * days) * RAD;
  const longitude = (280.459 + 0.98564736 * days + 1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * RAD;
  const tilt = 23.439 * RAD;
  const declination = Math.asin(Math.sin(tilt) * Math.sin(longitude));
  const ascension = Math.atan2(Math.cos(tilt) * Math.sin(longitude), Math.cos(longitude));
  const sidereal = (280.46062 + 360.98564737 * days + lon) * RAD;
  return Math.asin(
    Math.sin(lat * RAD) * Math.sin(declination) +
    Math.cos(lat * RAD) * Math.cos(declination) * Math.cos(sidereal - ascension),
  ) / RAD;
}

export const themeAt = (ms: number): Theme => (sunAltitude(ms) > HORIZON ? 'day' : 'night');

/** The next sunrise or sunset, to the minute. */
export function nextChange(ms: number): number {
  const now = themeAt(ms);
  let at = ms;
  while (themeAt(at) === now) at += 60_000;
  return at;
}

/** The theme to show, kept up to date while the page is open. */
export function useTheme(light: Light): Theme {
  const [sun, setSun] = useState(() => themeAt(Date.now()));
  useEffect(() => {
    const timer = setInterval(() => setSun(themeAt(Date.now())), 60_000);
    return () => clearInterval(timer);
  }, []);
  const theme = light === 'auto' ? sun : light;
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    // The phone's own bar at the top of the screen.
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'day' ? '#ffffff' : '#18213a');
  }, [theme]);
  return theme;
}
