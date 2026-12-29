import { existsSync } from 'node:fs';
import path from 'node:path';
import compression from 'compression';
import express from 'express';
import type { BusesResponse, StopResponse, TrainsResponse, TripResponse } from '../shared/types.ts';
import { busStop } from './arrivals.ts';
import { readClosures } from './closures.ts';
import { readWeather } from './weather.ts';
import { config } from './config.ts';
import { DailyQuota } from './quota.ts';
import { RailTimetable } from './rail.ts';
import { BusFeed } from './realtime.ts';
import { StaticFeed, type StaticData } from './static.ts';

const epoch = () => Math.floor(Date.now() / 1000);

const translinkStatic = new StaticFeed('translink', config.translink.staticUrl);
const bctransitStatic = new StaticFeed('bctransit', config.bctransit.staticUrl);

const { apiKey } = config.translink;
const translink = new BusFeed({
  system: 'translink',
  url: apiKey ? `${config.translink.positionsUrl}?apikey=${encodeURIComponent(apiKey)}` : null,
  pollSeconds: config.translink.pollSeconds,
  quota: new DailyQuota(
    path.join(config.cacheDir, 'translink-usage.json'),
    config.translink.dailyLimit,
  ),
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

app.get('/api/stop', (req, res) => {
  const id = String(req.query.id ?? '');
  const [kind = '', ...rest] = id.split(':');
  const stopId = rest.join(':');
  const now = epoch();
  const feeds = { translink: [translinkStatic, translink], bctransit: [bctransitStatic, bctransit] } as const;
  let stop: Omit<StopResponse, 'id' | 'now'> | null | undefined = null;
  if (kind === 'station') stop = railTimetable()?.station(stopId, now);
  else if (kind === 'translink' || kind === 'bctransit') {
    const [timetable, buses] = feeds[kind];
    stop = timetable.data && busStop(timetable.data, kind, stopId, buses.liveTrips(now), now);
  }
  if (stop) res.set('Cache-Control', 'no-store').json({ id, now, ...stop } satisfies StopResponse);
  else res.status(404).json({ message: 'Unknown stop' });
});

app.get('/api/weather', async (_req, res) => {
  res.set('Cache-Control', 'no-store').json(await readWeather(epoch()));
});

app.get('/api/closures', async (_req, res) => {
  res.set('Cache-Control', 'no-store').json(await readClosures(epoch()));
});

const dist = path.resolve('dist');
if (existsSync(dist)) app.use(express.static(dist));

app.listen(config.port, () => {
  console.log(`API on http://localhost:${config.port}`);
  if (!apiKey) console.log('No TRANSLINK_API_KEY set: TransLink buses are off.');
  void translinkStatic.start();
  void bctransitStatic.start();
});
