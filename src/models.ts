/**
 * Vehicle models built from boxes, in metres: x forward, y left, z up, with
 * the origin on the ground at the vehicle's centre.
 */

import type { Theme } from './theme.ts';

/** Floats per vertex: position 3, normal 3, colour 4, glow 1. */
export const STRIDE = 11;

type RGB = [number, number, number];
export type ModelKind = 'bus' | 'skytrain' | 'locomotive' | 'coach' | 'seabus';

export interface Model {
  solid: Float32Array;
  /** On the ground: headlights and a halo in the vehicle's colour at night, a shadow by day. */
  light: Float32Array;
}

export const LENGTHS: Record<ModelKind, number> = { bus: 12, skytrain: 16.5, locomotive: 18, coach: 25, seabus: 34 };
/** Gap between coupled cars. */
export const COUPLING = 0.8;

export const hexToRgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as RGB;
const shade = (c: RGB, f: number): RGB => c.map((v) => Math.min(1, v * f)) as RGB;

const WHITE: RGB = [0.93, 0.95, 0.98];
const LIT_GLASS: RGB = [1, 0.88, 0.62];
const DAY_GLASS: RGB = [0.16, 0.22, 0.31];
const DARK: RGB = [0.09, 0.11, 0.17];
const TAIL: RGB = [1, 0.12, 0.15];
const HEAD: RGB = [1, 0.97, 0.85];

class Mesh {
  readonly data: number[] = [];

  constructor(readonly glass: RGB = DAY_GLASS) {}

  quad(points: number[][], normal: number[], color: RGB, glow: number, alphas = [1, 1, 1, 1]) {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      this.data.push(...points[i]!, ...normal, ...color, alphas[i]!, glow);
    }
  }

  /** A box; `taper` pulls the top edges in at the front and back. */
  box(x0: number, x1: number, halfWidth: number, z0: number, z1: number, color: RGB, glow = 0, taperFront = 0, taperBack = 0, y = 0) {
    const l = y + halfWidth;
    const r = y - halfWidth;
    const f = x1 - taperFront;
    const b = x0 + taperBack;
    this.quad([[b, r, z1], [f, r, z1], [f, l, z1], [b, l, z1]], [0, 0, 1], color, glow);
    this.quad([[x0, l, z0], [x1, l, z0], [f, l, z1], [b, l, z1]], [0, 1, 0], color, glow);
    this.quad([[x0, r, z0], [x1, r, z0], [f, r, z1], [b, r, z1]], [0, -1, 0], color, glow);
    this.quad([[x1, r, z0], [x1, l, z0], [f, l, z1], [f, r, z1]], [1, 0, 0.2], color, glow);
    this.quad([[x0, r, z0], [x0, l, z0], [b, l, z1], [b, r, z1]], [-1, 0, 0.2], color, glow);
  }

  windows(x0: number, x1: number, halfWidth: number, z0: number, z1: number, pane: number, gap: number) {
    for (let x = x0; x + pane <= x1 + 0.01; x += pane + gap) {
      for (const side of [1, -1]) {
        const y = side * (halfWidth + 0.02);
        this.quad([[x, y, z0], [x + pane, y, z0], [x + pane, y, z1], [x, y, z1]], [0, side, 0], this.glass, 1);
      }
    }
  }

  lamps(x: number, halfWidth: number, z: number, color: RGB, size = 0.28) {
    const nx = Math.sign(x);
    for (const y of [halfWidth - 0.4, 0.4 - halfWidth]) {
      this.quad([[x, y - size, z - size], [x, y + size, z - size], [x, y + size, z + size], [x, y - size, z + size]], [nx, 0, 0], color, 1);
    }
  }

  wheels(xs: number[], halfWidth: number, radius: number) {
    for (const x of xs) this.box(x - radius, x + radius, halfWidth, 0, radius * 1.7, DARK);
  }
}

const ground = 0.12;

function halo(mesh: Mesh, halfLength: number, halfWidth: number, color: RGB, strength: number, o: number, ends: { front: boolean; back: boolean }) {
  const x = halfLength;
  const y = halfWidth;
  // A lit core that fades out around the vehicle.
  const inner = [[-x, -y], [x, -y], [x, y], [-x, y]];
  // Between coupled cars the light runs on, instead of doubling up.
  const b = -x - (ends.back ? o : 0);
  const f = x + (ends.front ? o : 0);
  const outer = [[b, -y - o], [f, -y - o], [f, y + o], [b, y + o]];
  mesh.quad(inner.map(([a, b]) => [a!, b!, ground]), [0, 0, 1], color, 1, Array(4).fill(strength));
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    mesh.quad([inner[i]!, inner[j]!, outer[j]!, outer[i]!].map(([a, b]) => [a!, b!, ground]), [0, 0, 1], color, 1, [strength, strength, 0, 0]);
  }
}

function headlights(mesh: Mesh, x: number, halfWidth: number) {
  const z = ground + 0.05;
  mesh.quad([[x, -halfWidth, z], [x, halfWidth, z], [x + 22, halfWidth * 3.5, z], [x + 22, -halfWidth * 3.5, z]], [0, 0, 1], HEAD, 1, [0.5, 0.5, 0, 0]);
}

/** `ends` says which ends of the train this car forms. */
export function buildModel(kind: ModelKind, color: RGB, ends: { front: boolean; back: boolean }, theme: Theme): Model {
  const night = theme === 'night';
  const m = new Mesh(night ? LIT_GLASS : DAY_GLASS);
  const light = new Mesh();
  const half = LENGTHS[kind] / 2;
  if (kind === 'bus') {
    m.wheels([-half + 2.8, half - 2.8], 1.28, 0.5);
    m.box(-half, half, 1.3, 0.35, 2.9, color, 0, 0.35, 0.1);
    m.box(-half + 0.5, half - 0.8, 1.12, 2.9, 3.15, shade(color, 1.12), 0, 0.3, 0.3);
    m.box(-half + 1, -half + 3.6, 0.85, 3.15, 3.4, shade(color, 0.8));
    m.windows(-half + 0.8, half - 1.2, 1.3, 1.35, 2.35, 1.5, 0.25);
    m.box(half - 0.45, half + 0.03, 1.15, 1.2, 2.5, m.glass, 1, 0.2);
    m.box(-half - 0.03, -half + 0.2, 0.95, 1.6, 2.4, m.glass, 0.8);
    m.lamps(half + 0.04, 1.3, 0.75, HEAD);
    m.lamps(-half - 0.05, 1.3, 0.9, TAIL);
  } else if (kind === 'skytrain') {
    m.box(-half + 1.5, half - 1.5, 1.0, 0.1, 0.6, DARK);
    m.box(-half, half, 1.3, 0.5, 1.35, color, 0.25, ends.front ? 0.2 : 0, ends.back ? 0.2 : 0);
    m.box(-half + (ends.back ? 0.2 : 0), half - (ends.front ? 0.2 : 0), 1.3, 1.35, 3.1, WHITE, 0, ends.front ? 1.3 : 0, ends.back ? 1.3 : 0);
    m.box(-half + 2, half - 2, 0.8, 3.1, 3.3, shade(WHITE, 0.75));
    m.windows(-half + 1.6, half - 1.6, 1.3, 1.6, 2.5, 1.7, 0.4);
  } else if (kind === 'seabus') {
    // Two hulls, and the same at both ends: it never turns around.
    for (const y of [4.3, -4.3]) m.box(-half + 1, half - 1, 1.7, 0, 1.7, DARK, 0, -0.8, -0.8, y);
    m.box(-half, half, 6.2, 1.6, 2.5, color);
    m.box(-half + 1.5, half - 1.5, 5.8, 2.5, 5.2, WHITE, 0, 1.2, 1.2);
    m.windows(-half + 3.4, half - 3.4, 5.8, 3.1, 4.4, 2.2, 0.4);
    m.box(half - 2.5, half - 1.7, 4.6, 3.1, 4.4, m.glass, 1, 0.5);
    m.box(-half + 1.7, -half + 2.5, 4.6, 3.1, 4.4, m.glass, 1, 0, 0.5);
    m.box(-half + 4, half - 4, 4.6, 5.2, 5.5, shade(WHITE, 0.75));
    m.box(-3, 3, 2.4, 5.5, 7.9, WHITE, 0, 0.6, 0.6);
    m.box(-2.7, 2.7, 2.44, 6.4, 7.3, m.glass, 1, 0.2, 0.2);
    m.box(-0.2, 0.2, 0.2, 7.9, 11, shade(color, 1.2));
  } else if (kind === 'locomotive') {
    m.box(-half + 1, half - 1, 1.2, 0.2, 1, DARK);
    m.box(-half, half - 4.5, 1.45, 1, 4.3, color);
    m.box(half - 4.5, half, 1.45, 1, 4.4, shade(color, 1.1), 0, 1.8);
    m.box(-half, half, 1.48, 1.5, 1.85, [1, 0.85, 0.3], 0.3);
    m.box(half - 1.55, half - 0.75, 1.2, 2.9, 3.8, m.glass, 1, 0.5);
    m.box(-half + 2, half - 6, 0.7, 4.3, 4.65, shade(color, 0.7));
  } else {
    m.box(-half + 1, half - 1, 1.2, 0.2, 0.7, DARK);
    m.box(-half, half, 1.45, 0.6, 4.5, WHITE, 0, 0.2, 0.2);
    m.box(-half, half, 1.48, 2.35, 2.75, color, 0.4);
    m.windows(-half + 1.2, half - 1.2, 1.45, 1.2, 2.1, 1.7, 0.4);
    m.windows(-half + 1.2, half - 1.2, 1.45, 3.0, 3.9, 1.7, 0.4);
  }
  if (kind !== 'bus') {
    const z = kind === 'skytrain' ? 1 : 1.3;
    const side = kind === 'seabus' ? 5.6 : 1.3;
    const height = kind === 'seabus' ? 2.1 : z;
    if (ends.front) m.lamps(half + 0.03, side, height, HEAD, 0.22);
    if (ends.back) m.lamps(-half - 0.03, side, height, TAIL, 0.22);
  }
  halo(light, half + (kind === 'bus' ? 0 : COUPLING / 2), kind === 'seabus' ? 5.8 : 1.2, night ? color : [0, 0, 0], 0.3, night ? 5 : 1.6, ends);
  if (night && ends.front) headlights(light, half, kind === 'seabus' ? 4 : 1.1);
  return { solid: new Float32Array(m.data), light: new Float32Array(light.data) };
}
