import { useEffect, useRef } from 'react';
import type { TripStop } from '../shared/types.ts';
import { formatPacificTime } from '../shared/time.ts';

interface Props {
  stops: TripStop[];
  /** Index of the next stop, or -1. */
  next: number;
  delay: number;
  color: string;
  onStop?: (stop: TripStop) => void;
}

export function StopList({ stops, next, delay, color, onStop }: Props) {
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    // Keep the next stop in sight, with the one before it for context.
    const row = list.current?.children[Math.max(0, next - 1)] as HTMLElement | undefined;
    if (row) list.current!.scrollTop = row.offsetTop;
  }, [next]);
  return (
    <ol className="stops" ref={list} tabIndex={0} aria-label="Stops" style={{ '--route': color } as React.CSSProperties}>
      {stops.map((stop, i) => (
        <li key={i} className={i === next ? 'next' : i < next ? 'past' : undefined} aria-current={i === next ? 'step' : undefined}>
          {onStop ? <button type="button" onClick={() => onStop(stop)}>{stop.name}</button> : <span>{stop.name}</span>}
          <time>{formatPacificTime(stop.time + delay)}</time>
        </li>
      ))}
    </ol>
  );
}
