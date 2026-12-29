import type { RadarResponse } from '../shared/types.ts';
import { Source } from './source.ts';

const SERVICE = 'https://geo.weather.gc.ca/geomet?service=WMS&version=1.3.0';
const LAYER = 'RADAR_1KM_RRAI';
const KEEP_SECONDS = 3600;
/** West, south, east, north: the Lower Mainland with room for rain on its way. */
const BOUNDS = [-124.6, 48.5, -120.9, 49.9] as const;
const WIDTH = 1110;

const EARTH = 6378137;
const mercatorX = (lon: number) => (EARTH * lon * Math.PI) / 180;
const mercatorY = (lat: number) => EARTH * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

/** The moments there are pictures of, from a range such as "2026-12-29T03:00:00Z/2026-12-29T06:00:00Z/PT6M". */
export function radarTimes(capabilities: string, keep = KEEP_SECONDS): number[] {
  const range = /<Dimension[^>]*name="time"[^>]*>\s*([^<]+?)\s*<\/Dimension>/.exec(capabilities)?.[1] ?? '';
  const [from = '', to = '', step = ''] = range.split('/');
  const [first, last] = [Date.parse(from) / 1000, Date.parse(to) / 1000];
  const every = Number(/^PT(\d+)M$/.exec(step)?.[1]) * 60;
  if (!first || !last || !every) throw new Error('No times in the answer');
  const times: number[] = [];
  for (let time = last; time >= first && time >= last - keep; time -= every) times.unshift(time);
  return times;
}

export function radarPictureUrl(time: number): string {
  const [west, south, east, north] = BOUNDS;
  const box = [mercatorX(west), mercatorY(south), mercatorX(east), mercatorY(north)];
  const height = Math.round((WIDTH * (box[3]! - box[1]!)) / (box[2]! - box[0]!));
  return `${SERVICE}&request=GetMap&layers=${LAYER}&styles=&crs=EPSG:3857&bbox=${box.map(Math.round).join(',')}`
    + `&width=${WIDTH}&height=${height}&format=image/png&transparent=true&time=${new Date(time * 1000).toISOString().replace('.000', '')}`;
}

const source = new Source<number[]>('Radar', {
  url: `${SERVICE}&request=GetCapabilities&layer=${LAYER}`, refreshSeconds: 90, keepSeconds: 1800,
  decode: (bytes) => radarTimes(new TextDecoder().decode(bytes)), check: () => {},
});
const pictures = new Map<number, Promise<Buffer>>();

async function download(time: number): Promise<Buffer> {
  const res = await fetch(radarPictureUrl(time), { signal: AbortSignal.timeout(20_000) });
  // Problems come as a text with status 200.
  if (!res.ok || !res.headers.get('content-type')?.startsWith('image/png')) throw new Error(`No picture (HTTP ${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

export async function readRadar(now: number): Promise<RadarResponse> {
  const times = (await source.read(now)) ?? [];
  for (const time of pictures.keys()) if (!times.includes(time)) pictures.delete(time);
  return { times, bounds: [...BOUNDS] };
}

/** One picture, shared by all viewers. Null for a moment that isn't on offer or can't be had. */
export async function radarPicture(time: number, now: number): Promise<Buffer | null> {
  if (!source.latest(now)?.includes(time)) return null;
  if (!pictures.has(time)) pictures.set(time, download(time));
  try {
    return await pictures.get(time)!;
  } catch (err) {
    pictures.delete(time);
    console.warn(`[Radar] ${(err as Error).message}`);
    return null;
  }
}
