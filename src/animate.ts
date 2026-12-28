export interface Point {
  id: string;
  lon: number;
  lat: number;
}

/** A jump longer than this (about 3 km) is a new assignment, not movement. */
const MAX_GLIDE_DEGREES = 0.03;

/** Glides markers from where they are drawn now to their newest positions. */
export class Glider<T extends Point> {
  private from = new Map<string, Point>();
  private targets: T[] = [];
  private startedAt = 0;
  private duration = 0;

  set(targets: T[], now: number, duration: number) {
    this.from = new Map(this.at(now).map((p) => [p.id, p]));
    this.targets = targets;
    this.startedAt = now;
    this.duration = duration;
  }

  moving(now: number) {
    return now < this.startedAt + this.duration;
  }

  at(now: number): T[] {
    const f = this.duration ? Math.min(1, (now - this.startedAt) / this.duration) : 1;
    if (f >= 1) return this.targets;
    return this.targets.map((target) => {
      const from = this.from.get(target.id);
      if (
        !from ||
        Math.abs(target.lon - from.lon) + Math.abs(target.lat - from.lat) > MAX_GLIDE_DEGREES
      ) {
        return target;
      }
      return {
        ...target,
        lon: from.lon + (target.lon - from.lon) * f,
        lat: from.lat + (target.lat - from.lat) * f,
      };
    });
  }
}
