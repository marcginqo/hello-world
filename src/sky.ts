import type { Map as MapLibre } from 'maplibre-gl';
import type { Sky } from '../shared/types.ts';

// Mid-tones, so one set reads on both the light and the dark map.
const SUN = '#f2a900';
const MOON = '#8f87dd';
const CLOUD = '#8497b8';
const WATER = '#2f86e0';

const cloud = (y = 0) => `<path transform="translate(0 ${y})" fill="${CLOUD}" d="M10 25a6 6 0 0 1-.6-12A8 8 0 0 1 24.6 12 6.6 6.6 0 0 1 24.5 25z"/>`;
const rays = (x: number, y: number, r: number) =>
  Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI) / 4;
    const at = (d: number) => `${(x + Math.cos(a) * d).toFixed(1)} ${(y + Math.sin(a) * d).toFixed(1)}`;
    return `M${at(r + 2.5)}L${at(r + 5)}`;
  }).join('');
const sun = (x: number, y: number, r: number) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${SUN}"/><path d="${rays(x, y, r)}" stroke="${SUN}" stroke-width="2.2" stroke-linecap="round"/>`;
const moon = (x: number, y: number, s: number) =>
  `<path transform="translate(${x} ${y}) scale(${s})" fill="${MOON}" d="M3-10A10.5 10.5 0 1 0 10 5 8.5 8.5 0 0 1 3-10z"/>`;
const strokes = (d: string, color: string) => `<path d="${d}" stroke="${color}" stroke-width="2.4" stroke-linecap="round" fill="none"/>`;

const DRAWINGS: Record<Sky, string> = {
  sun: sun(16, 16, 6.5),
  moon: moon(16, 16, 1),
  partly: sun(11, 11, 4.5) + cloud(2),
  'partly-night': moon(11, 11, 0.75) + cloud(2),
  cloud: cloud(-1),
  rain: cloud(-5) + strokes('M11 24l-1.5 4M17 24l-1.5 4M23 24l-1.5 4', WATER),
  snow: cloud(-5) + strokes('M10 25v.1M16 28v.1M22 25v.1', WATER),
  storm: cloud(-5) + `<path d="M17 18l-5 7h4l-1.5 5 6-7h-4l2-5z" fill="${SUN}"/>`,
  fog: strokes('M6 11h20M9 16h17M6 21h18', CLOUD),
};

const NAMES = Object.keys(DRAWINGS) as Sky[];

export const skyUrl = (sky: Sky, size = 32) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32">${DRAWINGS[sky]}</svg>`,
  )}`;

export async function addSkyImages(map: MapLibre) {
  await Promise.all(NAMES.map(async (sky) => {
    const image = new Image(64, 64);
    image.src = skyUrl(sky, 64);
    await image.decode();
    if (!map.hasImage(`sky-${sky}`)) map.addImage(`sky-${sky}`, image, { pixelRatio: 2 });
  }));
}
