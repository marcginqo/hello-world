import type { Bus, ServiceAlert, StopResponse, Train } from '../shared/types.ts';

/** Alerts about the whole route or line; one closed stop further on isn't worth a warning. */
export const alertsForVehicle = (alerts: ServiceAlert[], vehicle: Bus | Train) =>
  alerts.filter((a) => a.routes.some((r) => r.whole && ('system' in vehicle
    ? a.system === vehicle.system && r.lineId === null && r.route === vehicle.route
    : r.lineId === vehicle.lineId)));

export const alertsAtStop = (alerts: ServiceAlert[], stopId: string) => alerts.filter((a) => a.stops.includes(stopId));

/** Alerts about the stop itself, then about the routes that call there. */
export function alertsForStop(alerts: ServiceAlert[], { id, groups }: Pick<StopResponse, 'id' | 'groups'>): ServiceAlert[] {
  const here = alertsAtStop(alerts, id);
  const routes = alerts.filter((a) => !here.includes(a) && a.routes.some((r) => r.whole && groups.some((g) =>
    g.system ? a.system === g.system && r.lineId === null && r.route === g.route : r.lineId === g.lineId)));
  return [...here, ...routes];
}

/** Trains reach the most people, so they come first. */
export function sections(alerts: ServiceAlert[]): { name: string; alerts: ServiceAlert[] }[] {
  const kind = (a: ServiceAlert) =>
    a.routes.some((r) => r.lineId) || a.stops.some((s) => s.startsWith('station:')) ? 'Trains and stations'
      : a.routes.some((r) => r.whole) ? 'Bus routes'
        : a.stops.length ? 'Bus stops' : 'General';
  return ['General', 'Trains and stations', 'Bus routes', 'Bus stops']
    .map((name) => ({ name, alerts: alerts.filter((a) => kind(a) === name) }))
    .filter((s) => s.alerts.length > 0);
}
