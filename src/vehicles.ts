import type { Map as MapLibre } from 'maplibre-gl';
import type { LineStatus } from '../shared/types.ts';
import { type BusKind, busColor, lineColor } from './systems.ts';
import type { Theme } from './theme.ts';

export type MarkerStyle = '3d' | 'pictures' | 'dots';

const GLASS = '#22304a';
const DARK = '#1b2330';

interface Picture {
  width: number;
  height: number;
  svg: string;
}

const picture = (width: number, height: number, body: string): Picture => ({
  width,
  height,
  svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${body}</svg>`,
});

const windows = (xs: number[], y: number, width: number, height: number) =>
  xs.map((x) => `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="2" fill="${GLASS}"/>`).join('');

const wheels = (xs: number[], y: number, r: number) =>
  xs.map((x) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${DARK}" stroke="#fff" stroke-width="2"/><circle cx="${x}" cy="${y}" r="${r / 3}" fill="#c5ccd6"/>`).join('');

// Every vehicle is drawn from the side, facing right.
const busPicture = (color: string) =>
  picture(120, 54,
    `<path d="M10 3H108Q115 3 116 11L118 30V42H2V11Q2 3 10 3Z" fill="${color}" stroke="${DARK}" stroke-width="2"/>` +
    windows([9, 29, 49], 11, 17, 16) +
    `<rect x="70" y="11" width="16" height="29" rx="2" fill="${GLASS}"/><path d="M78 11V40" stroke="${color}" stroke-width="2"/>` +
    `<path d="M92 11H108Q110 11 110.5 13L112.5 28H92Z" fill="${GLASS}"/>` +
    '<rect x="112" y="33" width="5" height="5" rx="1.5" fill="#ffd84d"/>' +
    wheels([27, 97], 43, 8.5));

const skytrainPicture = (color: string) =>
  picture(168, 48,
    `<path d="M14 4H80V40H3V26Q6 8 14 4Z" fill="#fff" stroke="${DARK}" stroke-width="2.5"/>` +
    `<path d="M88 4H154Q162 8 165 26V40H88Z" fill="#fff" stroke="${DARK}" stroke-width="2.5"/>` +
    `<rect x="79" y="9" width="10" height="28" fill="${DARK}"/>` +
    `<path d="M4 28H79V39H4ZM89 28H164V39H89Z" fill="${color}"/>` +
    `<path d="M15 10H24V24H8Q10 14 15 10ZM144 10H153Q158 14 160 24H144Z" fill="${DARK}"/>` +
    [30, 64, 94, 128].map((x) => `<rect x="${x}" y="10" width="10" height="14" rx="1.5" fill="#8fb6cc"/>`).join('') +
    [44, 108].map((x) => `<rect x="${x}" y="9" width="16" height="30" fill="#e7edf2" stroke="${DARK}" stroke-width="1.5"/><path d="M${x + 8} 9V39" stroke="${DARK}" stroke-width="1.5"/>`).join('') +
    `<path d="M0 45H168" stroke="${DARK}" stroke-width="3"/>`);

const coach = (x: number, color: string) =>
  `<rect x="${x}" y="3" width="66" height="40" rx="4" fill="#fff" stroke="${DARK}" stroke-width="2.5"/>` +
  `<rect x="${x + 1.5}" y="20" width="63" height="6" fill="${color}"/>` +
  windows([x + 6, x + 20, x + 34, x + 48], 8, 11, 9) +
  windows([x + 6, x + 20, x + 34, x + 48], 29, 11, 8);

const commuterPicture = (color: string) =>
  picture(230, 54,
    `<path d="M66 36H76M140 36H152" stroke="${DARK}" stroke-width="4"/>` +
    coach(3, color) + coach(75, color) +
    `<path d="M149 9H196L200 4H214L222 22L227 27V43H149Z" fill="${color}" stroke="${DARK}" stroke-width="2.5" stroke-linejoin="round"/>` +
    `<path d="M150 32H226V38H150Z" fill="#ffd84d"/><path d="M202 9H212L217 21H202Z" fill="${GLASS}"/>` +
    [158, 168, 178].map((x) => `<path d="M${x} 15V26" stroke="#fff" stroke-width="3"/>`).join('') +
    wheels([15, 57, 87, 129, 163, 178, 211], 45, 6));

const ferryPicture = (color: string) =>
  picture(150, 60,
    `<path d="M75 6V16" stroke="${DARK}" stroke-width="2.5"/>` +
    `<path d="M62 16H88L91 27H59Z" fill="#fff" stroke="${DARK}" stroke-width="2.5" stroke-linejoin="round"/><path d="M64 19H86L87.5 24H62.5Z" fill="${GLASS}"/>` +
    `<path d="M16 27H134L141 43H9Z" fill="#fff" stroke="${DARK}" stroke-width="2.5" stroke-linejoin="round"/>` +
    windows([24, 40, 56, 72, 88, 104, 120], 31, 11, 8) +
    `<path d="M3 43H147L143 51H7Z" fill="${color}" stroke="${DARK}" stroke-width="2.5" stroke-linejoin="round"/>` +
    `<path d="M10 52H140L132 58H18Z" fill="${DARK}"/>`);

export const busImage = (kind: BusKind, theme: Theme) => `vehicle-${kind}-${theme}`;
export const trainImage = (lineId: string, theme: Theme) => `vehicle-line-${lineId}-${theme}`;

export function busPictureOf(kind: BusKind, theme: Theme): Picture {
  return busPicture(busColor(kind, theme));
}

export function trainPictureOf(line: LineStatus, theme: Theme): Picture {
  const color = lineColor(line.color, theme);
  if (line.kind === 'ferry') return ferryPicture(color);
  return line.kind === 'commuter' ? commuterPicture(color) : skytrainPicture(color);
}

export const pictureUrl = (p: Picture) => `data:image/svg+xml,${encodeURIComponent(p.svg)}`;

/** On-screen length in pixels when zoomed right in, per metre of real vehicle. */
const METRES_PER_PIXEL_Z18 = (78_271 * Math.cos((49.2 * Math.PI) / 180)) / 2 ** 18;

/**
 * Length on screen by zoom. True scale would make a bus one pixel long over a
 * city, so sizes shrink more gently when zoomed out and are to scale from
 * `trueFrom` inwards.
 */
function lengthByZoom(metres: number, trueFrom: number, steps: [number, number][], width: number) {
  const real = (zoom: number) => (metres / METRES_PER_PIXEL_Z18) * 2 ** (zoom - 18);
  return [
    'interpolate', ['exponential', 2], ['zoom'],
    ...steps.flatMap(([zoom, pixels]) => [zoom, pixels / width]),
    trueFrom, real(trueFrom) / width,
    20, real(20) / width,
  ];
}

export const BUS_SIZE = lengthByZoom(12, 18, [[10.5, 13], [13, 27], [15, 38], [17, 50]], 120);
export const TRAIN_SIZE = {
  // Two cars, and a locomotive with two coaches: the parts that are drawn.
  skytrain: lengthByZoom(34, 17, [[10.5, 22], [13, 42], [15, 58]], 168),
  commuter: lengthByZoom(68, 17, [[10.5, 32], [13, 60], [15, 84]], 230),
  ferry: lengthByZoom(34, 17, [[10.5, 22], [13, 40], [15, 56]], 150),
};

export const PICTURES_FROM_ZOOM = 10.5;

/** Small and large versions, because shrinking one big image makes it shimmer. */
const RASTERS = { small: 0.4, large: 1.6 };
export const LARGE_FROM_ZOOM = 15.5;

/** Adds left- and right-facing images, so a westbound bus isn't upside down. */
export async function addPicture(map: MapLibre, name: string, p: Picture): Promise<void> {
  const image = new Image(p.width, p.height);
  image.src = pictureUrl(p);
  await image.decode();
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  for (const [size, scale] of Object.entries(RASTERS)) {
    for (const side of ['right', 'left']) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(p.width * scale * dpr);
      canvas.height = Math.round(p.height * scale * dpr);
      const ctx = canvas.getContext('2d')!;
      if (side === 'left') {
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const id = `${name}-${side}-${size}`;
      // The map may have been removed, or this added twice, while the image decoded.
      if (!map.style || map.hasImage(id)) continue;
      map.addImage(id, ctx.getImageData(0, 0, canvas.width, canvas.height), {
        pixelRatio: canvas.width / p.width,
      });
    }
  }
}

/** Which way to face and how far to tilt so the vehicle points along its heading, wheels down. */
export function orient(heading: number): { side: 'left' | 'right'; rotate: number } {
  return heading > 180 ? { side: 'left', rotate: heading - 270 } : { side: 'right', rotate: heading - 90 };
}
