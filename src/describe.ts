import { formatPacificTime, pacificOffsetSeconds } from '../shared/time.ts';
import type { Bus, Train, TripStop } from '../shared/types.ts';

/** Beyond this, the bus is more likely logged on to the wrong trip than really that far off. */
const BELIEVABLE_SECONDS = 40 * 60;

export function delayText(seconds: number | null): string | null {
  if (seconds === null || Math.abs(seconds) > BELIEVABLE_SECONDS) return null;
  const minutes = Math.round(seconds / 60);
  if (minutes === 0) return 'On time';
  return minutes > 0 ? `${minutes} min late` : `${-minutes} min early`;
}

export const busTitle = (bus: Bus) => bus.headsign || bus.routeName || 'Route unknown';

export function ageText(seconds: number): string {
  return seconds < 90 ? `${Math.max(0, Math.round(seconds))} s ago` : `${Math.round(seconds / 60)} min ago`;
}

export function untilText(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return minutes < 1 ? 'now' : `in ${minutes} min`;
}

/** Minutes for the coming hour, then the clock, with the day if it isn't today. */
export function arrivalText(time: number, now: number): string {
  const minutes = Math.round((time - now) / 60);
  if (minutes < 1) return 'Now';
  if (minutes < 60) return `${minutes} min`;
  const day = time - now > 18 * 3600
    ? `${new Date((time + pacificOffsetSeconds(time)) * 1000).toLocaleDateString('en-CA', { weekday: 'short', timeZone: 'UTC' })} `
    : '';
  return day + formatPacificTime(time);
}

/** Adds a bus's current delay to its timetable; trains are only known by timetable. */
export const delayOf = (vehicle: Bus | Train) => ('delay' in vehicle ? (vehicle.delay ?? 0) : 0);

/** Which of its stops a vehicle reaches next, or -1 if that can't be told. */
export function nextStopIndex(stops: TripStop[], vehicle: Bus | Train, now: number): number {
  // Off its route, only the feed knows.
  if ('delay' in vehicle && vehicle.delay === null) return stops.findIndex((s) => s.name === vehicle.nextStop);
  const delay = delayOf(vehicle);
  return stops.findIndex((s) => s.time + delay > now);
}

export function dateText(epoch: number): string {
  // A second earlier, so a day that ends at midnight keeps its own date.
  const at = epoch - 1;
  return new Date((at + pacificOffsetSeconds(at)) * 1000)
    .toLocaleDateString('en-CA', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' });
}
