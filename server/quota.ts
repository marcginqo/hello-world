import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { serviceDate } from '../shared/time.ts';

/** Counts requests per day on disk, so restarts can't burn through the key's limit. */
export class DailyQuota {
  constructor(private readonly file: string, private readonly limit: number) {}

  private used(date: string): number {
    try {
      const saved = JSON.parse(readFileSync(this.file, 'utf8')) as { date: string; count: number };
      return saved.date === date ? saved.count : 0;
    } catch {
      return 0;
    }
  }

  /** Records a request and returns true, or returns false when the day's limit is spent. */
  take(now: number): boolean {
    const date = serviceDate(now);
    const count = this.used(date);
    if (count >= this.limit) return false;
    mkdirSync(path.dirname(this.file), { recursive: true });
    writeFileSync(this.file, JSON.stringify({ date, count: count + 1 }));
    return true;
  }
}
