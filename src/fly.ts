import { type CameraState, offset } from './camera.ts';

/** What the pilot is asking for, each from -1 to 1. */
export interface FlyControls {
  forward: number;
  turn: number;
  climb: number;
}

export interface Flight {
  lon: number;
  lat: number;
  /** Metres above the ground. */
  altitude: number;
  heading: number;
  pitch: number;
  /** Eased versions of the controls, so nothing starts or stops with a jerk. */
  forward: number;
  turn: number;
  climb: number;
}

export const MIN_ALTITUDE = 40;
export const MAX_ALTITUDE = 3000;
const AREA = { west: -123.6, east: -121.4, south: 48.85, north: 49.6 };

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Take off looking at the spot in the middle of the map. */
export function takeOff(from: CameraState): Flight {
  const altitude = 450;
  const pitch = 66;
  const back = altitude * Math.tan((pitch * Math.PI) / 180);
  const at = offset(from.lon, from.lat, from.bearing, -back);
  return { ...at, altitude, pitch, heading: from.bearing, forward: 0, turn: 0, climb: 0 };
}

/** Moves the flight on by `dt` milliseconds. Higher up is faster, so it feels the same. */
export function fly(flight: Flight, controls: FlyControls, dt: number): Flight {
  const ease = 1 - Math.exp(-dt / 220);
  const seconds = dt / 1000;
  const forward = flight.forward + (controls.forward - flight.forward) * ease;
  const turn = flight.turn + (controls.turn - flight.turn) * ease;
  const climb = flight.climb + (controls.climb - flight.climb) * ease;
  const heading = (flight.heading + turn * 60 * seconds + 360) % 360;
  const altitude = clamp(flight.altitude * Math.exp(climb * 0.9 * seconds), MIN_ALTITUDE, MAX_ALTITUDE);
  const speed = forward * Math.max(40, altitude * 0.7);
  const at = offset(flight.lon, flight.lat, heading, speed * seconds);
  return {
    lon: clamp(at.lon, AREA.west, AREA.east), lat: clamp(at.lat, AREA.south, AREA.north),
    altitude, heading, pitch: flight.pitch, forward, turn, climb,
  };
}

/** Turns the view by a drag of some pixels. */
export const look = (flight: Flight, dx: number, dy: number): Flight => ({
  ...flight,
  heading: (flight.heading - dx * 0.25 + 360) % 360,
  pitch: clamp(flight.pitch + dy * 0.15, 0, 80),
});

const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export const compass = (heading: number) => POINTS[Math.round(heading / 45) % 8]!;
