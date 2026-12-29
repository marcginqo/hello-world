import { existsSync } from 'node:fs';
import path from 'node:path';
import compression from 'compression';
import express from 'express';
import type { AlertsResponse, BusesResponse, NearResponse, StopResponse, StopsResponse, TrainsResponse, TripResponse } from '../shared/types.ts';
import { cancelledTrips, currentAlerts, decodeAlerts } from './alerts.ts';
import { busStop } from './arrivals.ts';
import { type PlacedStop, servedStops, stopsNear } from './near.ts';
import { readClosures } from './closures.ts';
import { radarPicture, readRadar } from './radar.ts';
import { readWeather } from './weather.ts';
import { config } from './config.ts';
import { DailyQuota } from './quota.ts';
import { RailTimetable } from './rail.ts';
import { BusFeed } from './realtime.ts';
import { Source } from './source.ts';
import type { StaticData } from './static.ts';
import { bctransitStatic, translinkStatic } from './timetables.ts';

const MAX_STOPS = 20;

const epoch = () => Math.floor(Date.now() / 1000);

const { apiKey } = config.translink;
const quota = new DailyQuota(path.join(config.cacheDir, 'translink-usage.json'), config.translink.dailyLimit);
const translinkUrl = (url: string) => (apiKey ? `${url}?apikey=${encodeURIComponent(apiKey)}` : null);
const translink = new BusFeed({
  system: 'translink',
  url: translinkUrl(config.translink.positionsUrl),
  pollSeconds: config.translink.pollSeconds,
  quota,
  timetable: () => translinkStatic.data,
});
const bctransit = new BusFeed({
  system: 'bctransit',
  url: config.bctransit.positionsUrl,
  pollSeconds: config.bctransit.pollSeconds,
  timetable: () => bctransitStatic.data,
});

let rail: { source: StaticData; timetable: RailTimetable } | null = null;
function railTimetable(): RailTimetable | null {
  const source = translinkStatic.data;
  if (!source) return null;
  if (rail?.source !== source) rail = { source, timetable: new RailTimetable(source) };
  return rail.timetable;
}

const app = express();
app.disable('x-powered-by');
app.use(compression());

// Up as soon as the server listens; the timetables load in the background.
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

async function readBuses() {
  const asked = epoch();
  await Promise.all([translink.refresh(asked), bctransit.refresh(asked)]);
  // Downloads take time; count every path from the moment of the answer.
  const now = epoch();
  return [translink.read(now), bctransit.read(now), now] as const;
}

app.get('/api/buses', async (_req, res) => {
  const [a, b, now] = await readBuses();
  const body: BusesResponse = {
    now,
    buses: [...a.buses, ...b.buses],
    sources: { translink: a.status, bctransit: b.status },
  };
  res.set('Cache-Control', 'no-store').json(body);
});

app.get('/api/trains', (_req, res) => {
  const now = epoch();
  const timetable = railTimetable();
  const trains = timetable?.trainsAt(now) ?? [];
  const body: TrainsResponse = {
    now,
    ready: timetable !== null,
    message: timetable ? null : (translinkStatic.error ?? 'Loading the train timetable…'),
    trains,
    lines: timetable?.linesAt(now, trains) ?? [],
  };
  res.set('Cache-Control', 'no-store').json(body);
});

app.get('/api/network', (_req, res) => {
  const timetable = railTimetable();
  if (!timetable) res.status(503).json({ message: 'Loading' });
  else res.json(timetable.network());
});

app.get('/api/trip', (req, res) => {
  const id = String(req.query.id ?? '');
  const trip: TripResponse | null = translink.tripOf(id) ?? bctransit.tripOf(id) ?? railTimetable()?.tripOf(id) ?? null;
  if (trip) res.set('Cache-Control', 'no-store').json(trip);
  else res.status(404).json({ message: 'No route for this vehicle' });
});

const feeds = { translink: [translinkStatic, translink], bctransit: [bctransitStatic, bctransit] } as const;

const timetablesLoading = () => !translinkStatic.data || !bctransitStatic.data;

function readStop(id: string, now: number): StopResponse | null {
  const [kind = '', ...rest] = id.split(':');
  const stopId = rest.join(':');
  let stop: Omit<StopResponse, 'id' | 'now'> | null | undefined = null;
  if (kind === 'station') stop = railTimetable()?.station(stopId, now);
  else if (kind === 'translink' || kind === 'bctransit') {
    const [timetable, buses] = feeds[kind];
    const alerts = alertSources[kind]?.latest(now);
    const cancelled = alerts ? cancelledTrips(alerts, now) : undefined;
    stop = timetable.data && busStop(timetable.data, kind, stopId, buses.liveTrips(now), now, cancelled);
  }
  return stop ? { id, now, ...stop } : null;
}

app.get('/api/stop', (req, res) => {
  const stop = readStop(String(req.query.id ?? ''), epoch());
  if (stop) res.set('Cache-Control', 'no-store').json(stop);
  else res.status(404).json({ message: 'Unknown stop' });
});

/** Several stops at once: /api/stops?id=…&id=… */
app.get('/api/stops', (req, res) => {
  const now = epoch();
  const ids = [req.query.id ?? []].flat().map(String).slice(0, MAX_STOPS);
  const stops = ids.flatMap((id) => readStop(id, now) ?? []);
  res.set('Cache-Control', 'no-store').json({ now, loading: timetablesLoading(), stops } satisfies StopsResponse);
});

let everyStop: { sources: (StaticData | null)[]; stops: PlacedStop[] } | null = null;
function allStops(): PlacedStop[] {
  const sources = [translinkStatic.data, bctransitStatic.data];
  if (!everyStop || sources.some((s, i) => s !== everyStop!.sources[i])) {
    const rail = railTimetable();
    everyStop = {
      sources,
      stops: [
        ...(sources[0] ? servedStops(sources[0], 'translink', rail?.stopIds) : []),
        ...(sources[1] ? servedStops(sources[1], 'bctransit') : []),
        ...(rail?.network().stations.map(({ id, lon, lat }) => ({ id, lon, lat })) ?? []),
      ],
    };
  }
  return everyStop.stops;
}

/** The browser sends a rounded position and sorts by exact distance itself. */
app.get('/api/near', (req, res) => {
  const at = { lon: Number(req.query.lon), lat: Number(req.query.lat) };
  if (!Number.isFinite(at.lon) || !Number.isFinite(at.lat)) {
    res.status(400).json({ message: 'Needs lon and lat' });
    return;
  }
  res.set('Cache-Control', 'no-store').json({ loading: timetablesLoading(), stops: stopsNear(allStops(), at) } satisfies NearResponse);
});

app.get('/api/weather', async (_req, res) => {
  res.set('Cache-Control', 'no-store').json(await readWeather(epoch()));
});

const alertSource = (name: string, url: string | null, refreshSeconds: number, allow?: (now: number) => boolean) =>
  url ? new Source(`${name} alerts`, { url, refreshSeconds, keepSeconds: 3 * 3600, decode: decodeAlerts, check: () => {}, allow }) : null;
const alertSources = {
  translink: alertSource('TransLink', translinkUrl(config.translink.alertsUrl), config.translink.alertsSeconds, (now) => quota.take(now)),
  bctransit: alertSource('BC Transit', config.bctransit.alertsUrl, config.bctransit.alertsSeconds),
};

app.get('/api/alerts', async (_req, res) => {
  const now = epoch();
  const [a, b] = await Promise.all([alertSources.translink?.read(now), alertSources.bctransit?.read(now)]);
  const rail = railTimetable();
  const [ta, tb] = [translinkStatic.data, bctransitStatic.data];
  const ours = a && ta && currentAlerts(a, 'translink', ta, now, (id) => rail?.stationOf(id) ?? null);
  const theirs = b && tb && currentAlerts(b, 'bctransit', tb, now);
  const body: AlertsResponse = {
    missing: [...(ours ? [] : ['TransLink']), ...(theirs ? [] : ['BC Transit'])],
    alerts: [...(ours || []), ...(theirs || [])],
  };
  res.set('Cache-Control', 'no-store').json(body);
});

app.get('/api/radar', async (_req, res) => {
  res.set('Cache-Control', 'no-store').json(await readRadar(epoch()));
});

app.get('/api/radar/:time.png', async (req, res) => {
  const picture = await radarPicture(Number(req.params.time), epoch());
  if (picture) res.set('Cache-Control', 'public, max-age=7200, immutable').type('png').send(picture);
  else res.status(404).set('Cache-Control', 'no-store').json({ message: 'No such picture' });
});

app.get('/api/closures', async (_req, res) => {
  res.set('Cache-Control', 'no-store').json(await readClosures(epoch()));
});

const dist = path.resolve('dist');
if (existsSync(dist)) {
  // Tells the stored app that a page is really ours, not the host's.
  app.use(express.static(dist, { setHeaders: (res) => void res.setHeader('X-Transit-Live', '1') }));
}

app.listen(config.port, () => {
  console.log(`API on http://localhost:${config.port}`);
  if (!apiKey) console.log('No TRANSLINK_API_KEY set: TransLink buses are off.');
  void translinkStatic.start();
  void bctransitStatic.start();
});
