import GtfsRealtime from 'gtfs-realtime-bindings';
import type { AlertRoute, BusSystem, ServiceAlert } from '../shared/types.ts';
import { isRail, type StaticData } from './static.ts';

const { FeedMessage } = GtfsRealtime.transit_realtime;
type Feed = GtfsRealtime.transit_realtime.IFeedMessage;

/** GTFS numbers for what an alert means, the most disruptive first: no, reduced and delayed service, then detours. */
const WORST_FIRST = [1, 2, 3, 4, 6, 9, 11, 5];
const NO_SERVICE = 1;
/** An end further away than this is a placeholder. */
const FAR_AWAY = 400 * 86400;

export const decodeAlerts = (bytes: Uint8Array): Feed => FeedMessage.decode(bytes);

const text = (value: GtfsRealtime.transit_realtime.ITranslatedString | null | undefined) => {
  const all = value?.translation ?? [];
  const best = all.find((t) => !t.language || t.language.startsWith('en')) ?? all[0];
  return (best?.text ?? '')
    .replace(/<br\s*\/?>|<\/(p|li|div)>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
};

/** Alerts in force now, worst first. `stationOf` names the station a platform belongs to. */
export function currentAlerts(
  feed: Feed, system: BusSystem, data: StaticData, now: number, stationOf: (stopId: string) => string | null = () => null,
): ServiceAlert[] {
  const found = new Map<string, ServiceAlert & { rank: number }>();
  for (const { id, alert } of feed.entity ?? []) {
    if (!alert) continue;
    const periods = (alert.activePeriod ?? []).map((p) => ({ start: Number(p.start ?? 0), end: Number(p.end ?? 0) || Infinity }));
    const period = periods.find((p) => p.start <= now && now < p.end);
    if (periods.length && !period) continue;
    const title = text(alert.headerText);
    const detail = text(alert.descriptionText);
    if (!title && !detail) continue;

    // The same message is sometimes sent once per route.
    const key = `${title}|${detail}`;
    let entry = found.get(key);
    if (!entry) {
      const effect = Number(alert.effect ?? 8);
      const rank = WORST_FIRST.indexOf(effect);
      entry = {
        id: `${system}:${id}`, system, title: title || detail.split('\n')[0]!,
        detail: detail === title ? '' : detail, until: null, routes: [], stops: [], trips: [], places: [], rank: rank < 0 ? WORST_FIRST.length : rank,
      };
      found.set(key, entry);
    }
    if (period && period.end - now < FAR_AWAY) entry.until = Math.max(entry.until ?? 0, period.end);

    const { routes, stops, trips, places } = entry;
    const addStop = (stopId: string) => {
      const station = stationOf(stopId);
      const stop = station ? `station:${station}` : `${system}:${stopId}`;
      if (!stops.includes(stop)) stops.push(stop);
      const name = station ?? data.stops.get(stopId)?.name;
      if (name && !places.includes(name)) places.push(name);
    };
    // Closed stops are often only named in the text, with the whole route marked as affected.
    const code = /^Stop (\d{5})\b/.exec(title)?.[1];
    const named = code && [...data.stops].find(([, stop]) => stop.code === code)?.[0];
    if (named) addStop(named);
    const addRoute = (routeId: string, whole: boolean) => {
      const route = data.routes.get(routeId);
      if (!route) return;
      const next: AlertRoute = isRail(route.type) ? { route: '', lineId: routeId, whole } : { route: route.shortName, lineId: null, whole };
      const same = routes.find((r) => r.route === next.route && r.lineId === next.lineId);
      if (same) same.whole ||= whole;
      else routes.push(next);
    };
    for (const about of alert.informedEntity ?? []) {
      const routeId = about.routeId || about.trip?.routeId || data.trips.get(about.trip?.tripId ?? '')?.routeId;
      if (routeId) addRoute(routeId, !about.stopId && !about.trip && !named);
      else if (!about.stopId && Object.hasOwn(about, 'routeType') && isRail(about.routeType ?? -1)) {
        for (const route of data.routes.values()) if (route.type === about.routeType) addRoute(route.id, true);
      }
      if (about.stopId) addStop(about.stopId);
      const tripId = about.trip?.tripId;
      if (tripId && !trips.includes(tripId)) trips.push(tripId);
    }
  }
  return [...found.values()]
    .sort((a, b) => a.rank - b.rank)
    .map(({ rank: _, ...alert }) => ({
      ...alert, routes: alert.routes.sort((a, b) => a.route.localeCompare(b.route, 'en', { numeric: true })),
    }));
}

/** Trips that won't run, with the moment until which that holds. */
export function cancelledTrips(feed: Feed, now: number): Map<string, number> {
  const cancelled = new Map<string, number>();
  for (const { alert } of feed.entity ?? []) {
    if (Number(alert?.effect) !== NO_SERVICE) continue;
    const period = alert!.activePeriod?.find((p) => Number(p.start ?? 0) <= now && now < (Number(p.end ?? 0) || Infinity));
    // Trips return every day, so without an end there is no telling which day is meant.
    const until = Number(period?.end ?? 0);
    if (!until) continue;
    for (const { trip } of alert!.informedEntity ?? []) if (trip?.tripId) cancelled.set(trip.tripId, until);
  }
  return cancelled;
}
