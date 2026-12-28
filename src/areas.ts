type LngLat = [number, number];

interface Area {
  name: string;
  /** Tilted close-up for the 3D view. */
  close?: { center: LngLat; zoom: number };
  /** Flat overview for the other views. */
  view: { center: LngLat; zoom: number } | { bounds: [LngLat, LngLat] };
}

export const AREAS = {
  vancouver: {
    name: 'Vancouver',
    close: { center: [-123.1008, 49.2738], zoom: 15.6 },
    view: { center: [-123.112, 49.274], zoom: 13.2 },
  },
  valley: {
    name: 'Fraser Valley',
    view: { center: [-122.305, 49.045], zoom: 12 },
  },
  region: { name: 'All', view: { bounds: [[-123.28, 49.0], [-121.85, 49.36]] } },
} satisfies Record<string, Area>;

export type AreaId = keyof typeof AREAS;
export const area = (id: AreaId): Area => AREAS[id];
