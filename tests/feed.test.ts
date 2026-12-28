import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import GtfsRealtime from 'gtfs-realtime-bindings';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseLine } from '../server/csv.ts';
import { DailyQuota } from '../server/quota.ts';
import { BusFeed, decodeBuses, withoutRoute } from '../server/realtime.ts';

const { FeedMessage } = GtfsRealtime.transit_realtime;
const NOW = 1_798_484_000;

const feed = (ages: number[]) =>
  FeedMessage.encode(
    FeedMessage.fromObject({
      header: { gtfsRealtimeVersion: '2.0', timestamp: NOW },
      entity: ages.map((age, i) => ({
        id: String(i),
        vehicle: { vehicle: { id: `v${i}` }, position: { latitude: 49.1, longitude: -122.5 }, timestamp: NOW - age },
      })),
    }),
  ).finish();

afterEach(() => vi.unstubAllGlobals());

const open = (extra: Partial<ConstructorParameters<typeof BusFeed>[0]> = {}) =>
  new BusFeed({ system: 'translink', url: 'https://x/?apikey=SECRET', pollSeconds: 90, timetable: () => null, ...extra });

describe('decoding', () => {
  it('drops buses that stopped reporting and leaves unsent fields empty', () => {
    const buses = decodeBuses(feed([5, 3600]), 'translink', null, NOW);
    expect(buses).toHaveLength(1);
    expect(buses[0]).toMatchObject({ id: 'translink:v0', bearing: null, speedKmh: null, occupancy: null });
  });
  it('removes a route number repeated in the headsign', () => {
    expect(withoutRoute('23 Pacific/To Main St Station', '23')).toBe('Pacific/To Main St Station');
    expect(withoutRoute('099 Commercial-Broadway', '99')).toBe('Commercial-Broadway');
    expect(withoutRoute('22nd St Station', '22')).toBe('22nd St Station');
    expect(withoutRoute('Broadway - to Downtown', '57')).toBe('Broadway - to Downtown');
  });
  it('splits quoted CSV cells', () => {
    expect(parseLine('a,"b, ""c""",')).toEqual(['a', 'b, "c"', '']);
  });
});

describe('BusFeed', () => {
  it('shares one request between viewers until the interval passes', async () => {
    const fetchMock = vi.fn(async () => new Response(Buffer.from(feed([5]))));
    vi.stubGlobal('fetch', fetchMock);
    const f = open();
    await Promise.all([f.refresh(NOW), f.refresh(NOW)]);
    await f.refresh(NOW + 89);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await f.refresh(NOW + 90);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it('makes no request without a key', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(open({ url: null }).read(NOW).status.state).toBe('needs_key');
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('never exposes the key when a request fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => { throw new Error(`failed ${url}`); }));
    const f = open();
    await f.refresh(NOW);
    const result = f.read(NOW);
    expect(result.status.state).toBe('error');
    expect(JSON.stringify(result)).not.toContain('SECRET');
  });
  it('keeps the daily limit across restarts', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'quota-'));
    const file = path.join(dir, 'usage.json');
    try {
      expect(new DailyQuota(file, 2).take(NOW)).toBe(true);
      expect(new DailyQuota(file, 2).take(NOW)).toBe(true);
      expect(new DailyQuota(file, 2).take(NOW)).toBe(false);
      expect(new DailyQuota(file, 2).take(NOW + 86400)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});
