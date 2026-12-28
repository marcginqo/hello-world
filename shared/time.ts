/**
 * Pacific time that stays correct on machines with old timezone data.
 *
 * BC moved to permanent UTC-7 in 2026: clocks did not go back that November.
 * Node and browsers with older tz data still apply the change, which would put
 * every timetable-based train an hour off. From the cutover on we use UTC-7.
 */
const PERMANENT_FROM = Date.UTC(2026, 10, 1, 9) / 1000;
const HOUR = 3600;

function legacyOffsetHours(epoch: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Vancouver',
    hour: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(epoch * 1000);
  const local = Number(parts.find((p) => p.type === 'hour')?.value);
  const utc = new Date(epoch * 1000).getUTCHours();
  return (utc - local + 24) % 24 === 8 ? -8 : -7;
}

export function pacificOffsetSeconds(epoch: number): number {
  return (epoch >= PERMANENT_FROM ? -7 : legacyOffsetHours(epoch)) * HOUR;
}

/** Local calendar date as YYYYMMDD, shifted by whole days if asked. */
export function serviceDate(epoch: number, addDays = 0): string {
  const local = new Date((epoch + pacificOffsetSeconds(epoch)) * 1000);
  local.setUTCDate(local.getUTCDate() + addDays);
  return local.toISOString().slice(0, 10).replaceAll('-', '');
}

/** GTFS times count from "noon minus 12 hours" on the service date. */
export function serviceDayStart(date: string): number {
  const noonAsUtc =
    Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6, 8), 12) / 1000;
  return noonAsUtc - pacificOffsetSeconds(noonAsUtc + 7 * HOUR) - 12 * HOUR;
}

export function formatPacificTime(epoch: number): string {
  return new Date((epoch + pacificOffsetSeconds(epoch)) * 1000).toLocaleTimeString('en-CA', {
    timeZone: 'UTC',
    hour: 'numeric',
    minute: '2-digit',
  });
}
