import { LngLat, type Map as MapLibre } from 'maplibre-gl';

export const CAMERAS = { behind: 'Behind', cab: 'Cab', drone: 'Drone', above: 'Above' };
export type CameraMode = keyof typeof CAMERAS;

export interface CameraState {
  lon: number;
  lat: number;
  zoom: number;
  pitch: number;
  bearing: number;
}

const METRES_PER_DEGREE = 111_320;

export function offset(lon: number, lat: number, heading: number, metres: number) {
  const a = (heading * Math.PI) / 180;
  return {
    lon: lon + (Math.sin(a) * metres) / METRES_PER_DEGREE / Math.cos((lat * Math.PI) / 180),
    lat: lat + (Math.cos(a) * metres) / METRES_PER_DEGREE,
  };
}

/** Shortest turn from one compass direction to another, -180 to 180. */
export const turn = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;

export function currentCamera(map: MapLibre): CameraState {
  const { lng, lat } = map.getCenter();
  return { lon: lng, lat, zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() };
}

export function mix(a: CameraState, b: CameraState, f: number): CameraState {
  const m = (x: number, y: number) => x + (y - x) * f;
  return {
    lon: m(a.lon, b.lon), lat: m(a.lat, b.lat), zoom: m(a.zoom, b.zoom), pitch: m(a.pitch, b.pitch),
    bearing: a.bearing + turn(a.bearing, b.bearing) * f,
  };
}

/** Where the camera belongs for a vehicle whose front is at this spot. */
export function rideCamera(
  map: MapLibre,
  mode: CameraMode,
  at: { lon: number; lat: number; heading: number; long: boolean },
  now: number,
): CameraState {
  const { lon, lat, heading, long } = at;
  if (mode === 'above') return { lon, lat, zoom: long ? 17 : 17.6, pitch: 0, bearing: 0 };
  if (mode === 'drone') {
    return { lon, lat, zoom: long ? 17.4 : 18.1, pitch: 58, bearing: (now / 250) % 360 };
  }
  const [back, height, ahead] = mode === 'cab' ? [0.5, 3.6, 34] : long ? [75, 34, 12] : [42, 19, 10];
  const from = offset(lon, lat, heading, mode === 'cab' ? back : -back);
  const to = offset(lon, lat, heading, ahead);
  const view = map.calculateCameraOptionsFromTo(new LngLat(from.lon, from.lat), height, new LngLat(to.lon, to.lat), 0);
  const center = LngLat.convert(view.center!);
  return {
    lon: center.lng, lat: center.lat,
    zoom: Math.min(view.zoom!, 21.9), pitch: Math.min(view.pitch!, 84.5), bearing: heading,
  };
}
