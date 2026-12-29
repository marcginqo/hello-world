import { createWriteStream } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import { config } from './config.ts';
import { loadSnapshot, saveSnapshot, type SnapshotInfo } from './snapshot.ts';
import { parseStatic, type StaticData } from './static.ts';

const REFRESH_MS = 24 * 3600 * 1000;
/** Lets the first visitor's page load before the server gets busy with an update. */
const SETTLE_MS = 90 * 1000;

/**
 * One agency's timetable. It starts from the copy made when the site was built,
 * so it is there within seconds, and is updated in the background once that
 * copy is a day old.
 */
export class StaticFeed {
  data: StaticData | null = null;
  error: string | null = null;
  private info: SnapshotInfo = { checkedAt: 0, lastModified: null };
  private readonly snapshot: string;

  constructor(private readonly name: string, private readonly url: string) {
    this.snapshot = path.join(config.cacheDir, `${name}.timetable`);
  }

  async start(): Promise<void> {
    await this.load();
    if (this.data) setTimeout(() => void this.refresh(), SETTLE_MS).unref();
    else await this.refresh();
    setInterval(() => void this.refresh(), 3600 * 1000).unref();
  }

  /** Makes sure a recent copy is on disk. Problems are left for the server to retry. */
  async prepare(): Promise<void> {
    await this.load();
    const before = this.info;
    await this.refresh();
    if (this.data && this.info !== before) await saveSnapshot(this.snapshot, this.data, this.info);
  }

  private async load(): Promise<void> {
    const started = Date.now();
    const saved = await loadSnapshot(this.snapshot);
    if (!saved) return;
    ({ data: this.data, info: this.info } = saved);
    console.log(`[${this.name}] timetable read in ${Date.now() - started} ms`);
  }

  private async refresh(): Promise<void> {
    if (this.data && Date.now() - this.info.checkedAt < REFRESH_MS) return;
    const zip = path.join(config.cacheDir, `${this.name}.zip`);
    try {
      await mkdir(config.cacheDir, { recursive: true });
      const { lastModified } = this.info;
      const res = await fetch(this.url, {
        headers: this.data && lastModified ? { 'If-Modified-Since': lastModified } : {},
        signal: AbortSignal.timeout(180_000),
      });
      const checkedAt = Date.now();
      if (res.status === 304 && this.data) {
        this.info = { checkedAt, lastModified };
        console.log(`[${this.name}] timetable is still current`);
        return;
      }
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      await pipeline(Readable.fromWeb(res.body as ReadableStream), createWriteStream(zip));
      const data = await parseStatic(zip);
      if (!data.trips.size || !data.stopTimes.length) throw new Error('The file has no trips');
      this.data = data;
      this.info = { checkedAt, lastModified: res.headers.get('last-modified') };
      this.error = null;
      console.log(`[${this.name}] timetable updated in ${Date.now() - checkedAt} ms: ${data.trips.size} trips`);
    } catch (err) {
      if (!this.data) this.error = 'Timetable could not be loaded. The server retries every hour.';
      console.error(`[${this.name}] timetable: ${(err as Error).message}`);
    } finally {
      await rm(zip, { force: true });
    }
  }
}
