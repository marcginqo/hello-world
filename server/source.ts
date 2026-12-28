/** A public data source, downloaded only while someone is watching. */
export class Source<T> {
  private value: T | null = null;
  private updatedAt = 0;
  private lastAttempt = 0;
  private inFlight: Promise<void> | null = null;
  readonly name: string;
  private readonly options: { url: string; refreshSeconds: number; keepSeconds: number; check: (data: T, now: number) => void };

  constructor(name: string, options: Source<T>['options']) {
    this.name = name;
    this.options = options;
  }

  private async download(now: number) {
    try {
      const res = await fetch(this.options.url, { signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const next = (await res.json()) as T;
      this.options.check(next, now);
      this.value = next;
      this.updatedAt = now;
    } catch (err) {
      console.warn(`[${this.name}] ${(err as Error).message}`);
    }
  }

  /** The last good copy, or null once it is too old: showing nothing beats showing old news. */
  async read(now: number): Promise<T | null> {
    if (!this.inFlight && now - this.lastAttempt >= this.options.refreshSeconds) {
      this.lastAttempt = now;
      this.inFlight = this.download(now).finally(() => (this.inFlight = null));
    }
    if (now - this.updatedAt > this.options.keepSeconds) await this.inFlight;
    return now - this.updatedAt <= this.options.keepSeconds ? this.value : null;
  }
}
