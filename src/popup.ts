import type { Bus, LineStatus, Train } from '../shared/types.ts';
import { formatPacificTime } from '../shared/time.ts';
import { SYSTEM_NAMES } from './systems.ts';

/** Beyond this, the bus is more likely logged on to the wrong trip than really that far off. */
const BELIEVABLE_SECONDS = 40 * 60;

export function delayText(seconds: number | null): string | null {
  if (seconds === null || Math.abs(seconds) > BELIEVABLE_SECONDS) return null;
  const minutes = Math.round(seconds / 60);
  if (minutes === 0) return 'On time';
  return minutes > 0 ? `${minutes} min late` : `${-minutes} min early`;
}

export const busTitle = (bus: Bus) => bus.headsign || bus.routeName || 'Route unknown';

function content(title: string, rows: [string, string | null][], onRide: () => void): HTMLElement {
  const root = document.createElement('div');
  const heading = document.createElement('h2');
  heading.textContent = title;
  const list = document.createElement('dl');
  for (const [label, value] of rows) {
    if (!value) continue;
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.textContent = label;
    dd.textContent = value;
    list.append(dt, dd);
  }
  const ride = document.createElement('button');
  ride.type = 'button';
  ride.className = 'primary';
  ride.textContent = 'Ride along';
  ride.addEventListener('click', onRide);
  root.append(heading, list, ride);
  return root;
}

export function busPopup(bus: Bus, onRide: () => void): HTMLElement {
  const age = Math.max(0, Math.round(Date.now() / 1000 - bus.reportedAt));
  return content([bus.route, busTitle(bus)].filter(Boolean).join(' '), [
    ['Operator', SYSTEM_NAMES[bus.system]],
    ['Next stop', bus.nextStop],
    ['Timetable', delayText(bus.delay)],
    ['Speed', bus.speedKmh === null ? null : `${bus.speedKmh} km/h`],
    ['Seats', bus.occupancy],
    ['GPS report', age < 90 ? `${age} s ago` : `${Math.round(age / 60)} min ago`],
  ], onRide);
}

export function trainPopup(train: Train, lines: LineStatus[], onRide: () => void): HTMLElement {
  return content(`To ${train.headsign}`, [
    ['Line', lines.find((l) => l.id === train.lineId)?.name ?? null],
    ['Next station', train.nextStation],
    ['Scheduled', formatPacificTime(train.nextArrival)],
    ['Position', 'Estimated from the timetable'],
  ], onRide);
}
