type LngLat = [number, number];

export const AREAS = {
  vancouver: { name: 'Vancouver', center: [-123.112, 49.274] as LngLat, zoom: 13.2 },
  valley: { name: 'Fraser Valley', center: [-122.305, 49.045] as LngLat, zoom: 12 },
  region: { name: 'All', bounds: [[-123.28, 49.0], [-121.85, 49.36]] as [LngLat, LngLat] },
};

export type AreaId = keyof typeof AREAS;
