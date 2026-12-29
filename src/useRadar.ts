import { useEffect, useState } from 'react';
import type { RadarResponse } from '../shared/types.ts';
import { usePolling } from './usePolling.ts';

const FRAME_MS = 450;
/** The latest picture stays a little longer before the loop restarts. */
const LAST_MS = 1800;

const pictureUrl = (time: number) => `/api/radar/${time}.png`;

export interface Radar {
  /** Pictures that have been downloaded, oldest first. */
  times: number[];
  /** The moment on screen. */
  time: number | null;
  /** For the map; null while there is nothing to show. */
  picture: { url: string; bounds: RadarResponse['bounds'] } | null;
  playing: boolean;
  failed: boolean;
  setPlaying: (playing: boolean) => void;
  show: (time: number) => void;
}

/** The rain of the past hour, while `open`. */
export function useRadar(open: boolean): Radar {
  const { data, failed } = usePolling<RadarResponse>(open ? '/api/radar' : null, 90);
  const [loaded, setLoaded] = useState<ReadonlySet<number>>(new Set());
  const [chosen, setChosen] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const offered = data?.times.join() ?? '';

  // Have every picture ready, so playing doesn't stutter.
  useEffect(() => {
    if (!open || !offered) return;
    let current = true;
    for (const time of offered.split(',').map(Number)) {
      const image = new Image();
      image.onload = () => {
        if (current) setLoaded((before) => (before.has(time) ? before : new Set(before).add(time)));
      };
      image.src = pictureUrl(time);
    }
    return () => {
      current = false;
    };
  }, [open, offered]);

  useEffect(() => {
    if (!open) setPlaying(false);
    setChosen(null);
  }, [open]);

  const times = open ? (data?.times ?? []).filter((time) => loaded.has(time)) : [];
  const last = times.at(-1) ?? null;
  // Without a choice, follow the latest picture.
  const time = chosen !== null && times.includes(chosen) ? chosen : last;

  useEffect(() => {
    if (!playing || time === null || times.length < 2) return;
    const next = times[(times.indexOf(time) + 1) % times.length]!;
    const timer = setTimeout(() => setChosen(next), time === last ? LAST_MS : FRAME_MS);
    return () => clearTimeout(timer);
  });

  return {
    times, time, playing, setPlaying,
    picture: data && time !== null ? { url: pictureUrl(time), bounds: data.bounds } : null,
    failed: failed || (data !== null && data.times.length === 0),
    show: (moment) => {
      setPlaying(false);
      setChosen(moment === last ? null : moment);
    },
  };
}
