import GtfsRealtime from 'gtfs-realtime-bindings';
import type { AlertRoute, BusSystem, ServiceAlert } from '../shared/types.ts';
import { isRail, type StaticData } from './static.ts';

const { FeedMessage } = GtfsRealtime.transit_realtime;
type Feed = GtfsRealtime.transit_realtime.IFeedMessage;

/** GTFS numbers effects; the most disruptive come first here. */
const EFFECTS: [number, string][] = [
  [1, 'No service'], [2, 'Reduced service'], [3, 'Significant delays'], [4, 'Detour'], [6, 'Changed service'],
  [9, 'Stop moved'], [11, 'Accessibility issue'], [5, 'Additional service'],
];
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
      const rank = EFFECTS.findIndex(([code]) => code === effect);
      entry = {
        id: `${system}:${id}`, system, effect: EFFECTS[rank]?.[1] ?? null, title: title || detail.split('\n')[0]!,
        detail: detail === title ? '' : detail, until: null, routes: [], stops: [], places: [], rank: rank < 0 ? EFFECTS.length : rank,
      };
      found.set(key, entry);
    }
    if (period && period.end - now < FAR_AWAY) entry.until = Math.max(entry.until ?? 0, period.end);

    const { routes, stops, places } = entry;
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
      if (routeId) addRoute(routeId, !about.stopId && !about.trip);
      else if (!about.stopId && Object.hasOwn(about, 'routeType') && isRail(about.routeType ?? -1)) {
        for (const route of data.routes.values()) if (route.type === about.routeType) addRoute(route.id, true);
      }
      if (about.stopId) {
        const station = stationOf(about.stopId);
        const stop = station ? `station:${station}` : `${system}:${about.stopId}`;
        if (!stops.includes(stop)) stops.push(stop);
        const name = station ?? data.stops.get(about.stopId)?.name;
        if (name && !places.includes(name)) places.push(name);
      }
    }
  }
  return [...found.values()]
    .sort((a, b) => a.rank - b.rank)
    .map(({ rank: _, ...alert }) => ({
      ...alert, routes: alert.routes.sort((a, b) => a.route.localeCompare(b.route, 'en', { numeric: true })),
    }));
}
