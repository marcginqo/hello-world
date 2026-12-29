import type { FeatureCollection } from 'geojson';
import type { CustomLayerInterface, ExpressionSpecification, ImageSource, Map as MapLibre, SymbolLayerSpecification } from 'maplibre-gl';
import { BUILDINGS } from './mapStyle.ts';
import type { Theme } from './theme.ts';
import { BUS_SIZE, LARGE_FROM_ZOOM, type MarkerStyle, PICTURES_FROM_ZOOM, TRAIN_SIZE } from './vehicles.ts';

export const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };
/** In the 3D view, plain dots give way to glowing capsules here… */
const CAPSULES_FROM_ZOOM = 11;
/** …and capsules to 3D models here. */
export const MODELS_FROM_ZOOM = 15.2;

const FONT = ['Noto Sans Bold'];

const CLOSED = '#d3202f';
const LIMITED = '#ffb020';

const LAYERS_BY_STYLE: Record<MarkerStyle, string[]> = {
  '3d': ['bus-capsules', 'train-capsules', 'bus-chips'],
  pictures: ['bus-pictures', 'bus-picture-routes', 'skytrain-pictures', 'commuter-pictures', 'ferry-pictures'],
  dots: ['bus-arrows', 'bus-routes'],
};
const DOTS_UNTIL: Record<MarkerStyle, number> = { '3d': CAPSULES_FROM_ZOOM, pictures: PICTURES_FROM_ZOOM, dots: 24 };

export function showMarkers(map: MapLibre, style: MarkerStyle) {
  for (const [name, ids] of Object.entries(LAYERS_BY_STYLE)) {
    for (const id of ids) map.setLayoutProperty(id, 'visibility', name === style ? 'visible' : 'none');
  }
  // Zoomed far out, anything bigger than a dot would be a smudge.
  for (const id of ['buses', 'trains']) map.setLayerZoomRange(id, 0, DOTS_UNTIL[style]);
}

function canvas(width: number, height: number) {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return element.getContext('2d')!;
}

function addArrow(map: MapLibre) {
  const size = 32;
  const ctx = canvas(size, size);
  ctx.beginPath();
  ctx.moveTo(size / 2, 4);
  ctx.lineTo(size - 7, 21);
  ctx.lineTo(size / 2, 16);
  ctx.lineTo(7, 21);
  ctx.closePath();
  ctx.fill();
  map.addImage('vehicle-arrow', ctx.getImageData(0, 0, size, size), { sdf: true, pixelRatio: 2 });
}

/** A red disc with a white bar for closed, an amber triangle for restrictions. */
function addSigns(map: MapLibre) {
  const closed = canvas(56, 56);
  closed.fillStyle = '#fff';
  closed.arc(28, 28, 27, 0, Math.PI * 2);
  closed.fill();
  closed.fillStyle = CLOSED;
  closed.beginPath();
  closed.arc(28, 28, 23, 0, Math.PI * 2);
  closed.fill();
  closed.fillStyle = '#fff';
  closed.fillRect(14, 23, 28, 10);
  map.addImage('sign-closed', closed.getImageData(0, 0, 56, 56), { pixelRatio: 2 });
  const limited = canvas(56, 56);
  limited.lineJoin = 'round';
  limited.beginPath();
  limited.moveTo(28, 9);
  limited.lineTo(49, 46);
  limited.lineTo(7, 46);
  limited.closePath();
  limited.strokeStyle = '#3a2400';
  limited.lineWidth = 10;
  limited.stroke();
  limited.strokeStyle = LIMITED;
  limited.fillStyle = LIMITED;
  limited.lineWidth = 5;
  limited.stroke();
  limited.fill();
  limited.fillStyle = '#3a2400';
  limited.fillRect(25.5, 19, 5, 14);
  limited.fillRect(25.5, 37, 5, 5);
  map.addImage('sign-limited', limited.getImageData(0, 0, 56, 56), { pixelRatio: 2 });
}

/** A route-number plate and a glowing capsule in one colour. */
export function addColorImages(map: MapLibre, color: string) {
  if (map.hasImage(`plate-${color}`)) return;
  const plate = canvas(48, 48);
  plate.fillStyle = color;
  plate.beginPath();
  plate.roundRect(2, 2, 44, 44, 13);
  plate.fill();
  map.addImage(`plate-${color}`, plate.getImageData(0, 0, 48, 48), {
    pixelRatio: 2, stretchX: [[18, 30]], stretchY: [[18, 30]], content: [10, 6, 38, 42],
  });
  for (const [name, length] of [['capsule', 34], ['capsule-long', 84]] as const) {
    const w = length + 44;
    const ctx = canvas(w, 60);
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    for (const blur of [20, 8]) {
      ctx.shadowBlur = blur;
      ctx.beginPath();
      ctx.roundRect(22, 22, length, 16, 8);
      ctx.fill();
    }
    map.addImage(`${name}-${color}`, ctx.getImageData(0, 0, w, 60), { pixelRatio: 2 });
  }
}

type RadarPicture = { url: string; bounds: [number, number, number, number] };

/** Lays a radar picture over the land, beneath tracks, streets' signs and vehicles. */
export function showRadar(map: MapLibre, { url, bounds: [west, south, east, north] }: RadarPicture) {
  const source = map.getSource<ImageSource>('radar');
  if (source) {
    source.updateImage({ url });
    return;
  }
  map.addSource('radar', { type: 'image', url, coordinates: [[west, north], [east, north], [east, south], [west, south]] });
  map.addLayer({ id: 'radar', type: 'raster', source: 'radar', paint: { 'raster-opacity': 0.7, 'raster-fade-duration': 0 } }, 'tracks');
}

export function hideRadar(map: MapLibre) {
  if (map.getLayer('radar')) map.removeLayer('radar');
  if (map.getSource('radar')) map.removeSource('radar');
}

/** Colours of our own layers that differ by day and night. */
export function recolorLayers(map: MapLibre, theme: Theme) {
  const [base, contrast] = theme === 'night' ? ['#101728', '#f1f4fb'] : ['#ffffff', '#1d2942'];
  map.setPaintProperty('stations', 'circle-color', base);
  map.setPaintProperty('stations', 'circle-stroke-color', contrast);
  map.setPaintProperty('station-names', 'text-color', contrast);
  map.setPaintProperty('station-names', 'text-halo-color', base);
  map.setPaintProperty('route-stops', 'circle-color', base);
  map.setPaintProperty('listed-stops', 'circle-color', base);
  map.setPaintProperty('listed-stops', 'circle-stroke-color', contrast);
  for (const id of ['route-stop-names', 'next-stop-name', 'listed-stop-names', 'weather']) {
    map.setPaintProperty(id, 'text-color', contrast);
    map.setPaintProperty(id, 'text-halo-color', base);
  }
  for (const id of ['selected', 'chosen-stop']) map.setPaintProperty(id, 'circle-stroke-color', contrast);
  map.setPaintProperty('buses', 'circle-stroke-color', base);
  map.setPaintProperty('trains', 'circle-color', base);
  map.setPaintProperty('bus-picture-routes', 'text-halo-color', base);
}

export function addLayers(map: MapLibre, models: CustomLayerInterface) {
  addArrow(map);
  addSigns(map);
  for (const id of ['tracks', 'closures', 'closure-areas', 'closure-signs', 'weather', 'route', 'route-stops', 'chosen-stop', 'listed-stops', 'position', 'stations', 'buses', 'trains', 'selected']) {
    map.addSource(id, { type: 'geojson', data: EMPTY });
  }
  map.addLayer({
    id: 'tracks', type: 'line', source: 'tracks',
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: {
      'line-color': ['get', 'color'],
      'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.5, 14, 3, 18, 5],
      'line-opacity': 0.6,
    },
  }, BUILDINGS);
  map.addLayer({
    id: 'closure-areas', type: 'fill', source: 'closure-areas', minzoom: 12,
    paint: { 'fill-color': ['match', ['get', 'kind'], 'closed', CLOSED, LIMITED], 'fill-opacity': 0.45 },
  }, BUILDINGS);
  // Closed roads get red and white stripes.
  const closureWidth: ExpressionSpecification = ['interpolate', ['exponential', 1.6], ['zoom'], 9, 2.5, 14, 5, 17, 9, 20, 22];
  map.addLayer({
    id: 'closures', type: 'line', source: 'closures',
    paint: { 'line-color': ['match', ['get', 'kind'], 'closed', CLOSED, LIMITED], 'line-width': closureWidth },
  }, BUILDINGS);
  map.addLayer({
    id: 'closure-stripes', type: 'line', source: 'closures',
    paint: { 'line-color': ['match', ['get', 'kind'], 'closed', '#ffffff', '#3a2400'], 'line-width': closureWidth, 'line-dasharray': [1.2, 1.2] },
  }, BUILDINGS);
  for (const [id, width, blur, opacity] of [['route-glow', 14, 12, 0.5], ['route', 3.5, 0, 0.95]] as const) {
    map.addLayer({
      id, type: 'line', source: 'route',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': ['get', 'color'], 'line-blur': blur, 'line-opacity': opacity,
        'line-width': ['interpolate', ['linear'], ['zoom'], 12, width * 0.6, 17, width, 20, width * 2],
      },
    }, BUILDINGS);
  }
  // Beneath the buildings, so vehicles still show when those turn see-through.
  map.addLayer(models, BUILDINGS);
  map.addLayer({
    id: 'stations', type: 'circle', source: 'stations', minzoom: 10.5,
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 10.5, 1.5, 14, 4, 17, 6],
      'circle-stroke-width': 1.5,
    },
  });
  map.addLayer({
    id: 'station-names', type: 'symbol', source: 'stations', minzoom: 12,
    layout: {
      'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 12,
      'text-anchor': 'left', 'text-offset': [0.9, 0],
    },
    paint: { 'text-halo-width': 1.5 },
  });
  map.addLayer({
    id: 'closure-signs', type: 'symbol', source: 'closure-signs',
    filter: ['>=', ['zoom'], ['get', 'from']],
    layout: {
      'icon-image': ['concat', 'sign-', ['get', 'kind']],
      'icon-size': ['interpolate', ['linear'], ['zoom'], 9, 0.5, 14, 0.85, 17, 1.1],
      'symbol-sort-key': ['get', 'from'],
      // Signs may hide each other when zoomed out, but never a vehicle's label.
      'icon-ignore-placement': false, 'icon-padding': 0,
    },
  });
  map.addLayer({
    id: 'route-stops', type: 'circle', source: 'route-stops', minzoom: 10,
    paint: {
      'circle-radius': [
        'interpolate', ['linear'], ['zoom'],
        10, ['case', ['get', 'next'], 5, 1.5], 14, ['case', ['get', 'next'], 8, 4], 17, ['case', ['get', 'next'], 10, 6],
      ],
      'circle-stroke-color': ['get', 'color'], 'circle-stroke-width': ['case', ['get', 'next'], 4, 2],
      'circle-opacity': ['case', ['get', 'past'], 0.4, 1], 'circle-stroke-opacity': ['case', ['get', 'past'], 0.4, 1],
    },
  });
  for (const [id, next, minzoom] of [['route-stop-names', false, 15], ['next-stop-name', true, 10]] as const) {
    map.addLayer({
      id, type: 'symbol', source: 'route-stops', minzoom,
      filter: ['==', ['get', 'next'], next],
      layout: {
        'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': next ? 14 : 11,
        'text-anchor': 'left', 'text-offset': [1.1, 0], 'text-max-width': 12, 'text-allow-overlap': next,
      },
      paint: { 'text-halo-width': 1.8 },
    });
  }
  map.addLayer({
    id: 'bus-arrows', type: 'symbol', source: 'buses', minzoom: 11.5,
    filter: ['has', 'bearing'],
    layout: {
      'icon-image': 'vehicle-arrow', 'icon-rotate': ['get', 'bearing'],
      'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
      // Sits just outside the dot, pointing the way the bus is heading.
      'icon-offset': ['interpolate', ['linear'], ['zoom'], 11.5, ['literal', [0, -8]], 14, ['literal', [0, -18]]],
    },
    paint: { 'icon-color': ['get', 'color'] },
  });
  map.addLayer({
    id: 'buses', type: 'circle', source: 'buses',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 1.6, 11, 3.5, 14, 11],
      'circle-color': ['get', 'color'],
      'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 9, 0.3, 13, 1.5],
    },
  });
  map.addLayer({
    id: 'bus-routes', type: 'symbol', source: 'buses', minzoom: 13,
    layout: {
      'text-field': ['get', 'route'], 'text-font': FONT, 'text-size': 10,
      'text-allow-overlap': true, 'text-ignore-placement': true,
    },
    paint: { 'text-color': ['get', 'ink'] },
  });
  // Hollow rings mark trains as estimates; solid dots are GPS reports.
  map.addLayer({
    id: 'trains', type: 'circle', source: 'trains',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 3, 11, 5, 14, 9],
      'circle-stroke-color': ['get', 'color'],
      'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 8, 2, 11, 3, 14, 5],
    },
  });

  const vehicleSymbol = (id: string, source: string, layout: SymbolLayerSpecification['layout']): SymbolLayerSpecification => ({
    id, type: 'symbol', source,
    layout: {
      visibility: 'none',
      'icon-rotation-alignment': 'map',
      'icon-allow-overlap': true, 'icon-ignore-placement': true,
      ...layout,
    },
  });
  for (const [id, source, image] of [['bus-capsules', 'buses', 'capsule-'], ['train-capsules', 'trains', 'capsule-long-']] as const) {
    map.addLayer({
      ...vehicleSymbol(id, source, {
        'icon-image': ['concat', image, ['get', 'color']],
        'icon-size': ['interpolate', ['exponential', 1.5], ['zoom'], CAPSULES_FROM_ZOOM, 0.4, 15, 1],
        'icon-rotate': ['-', ['get', 'facing'], 90],
        'icon-pitch-alignment': 'map',
      }),
      minzoom: CAPSULES_FROM_ZOOM, maxzoom: MODELS_FROM_ZOOM,
    });
  }
  map.addLayer({
    ...vehicleSymbol('bus-chips', 'buses', {
      'text-field': ['get', 'route'], 'text-font': FONT,
      'text-size': ['interpolate', ['linear'], ['zoom'], 13, 9, 17, 14],
      'text-anchor': 'bottom', 'text-offset': [0, -1.5],
      'text-allow-overlap': true, 'text-ignore-placement': true,
      'icon-image': ['concat', 'plate-', ['get', 'color']], 'icon-text-fit': 'both',
      'icon-rotation-alignment': 'viewport',
    }),
    paint: { 'text-color': ['get', 'ink'] },
    minzoom: 13,
    filter: ['all', ['!=', ['get', 'route'], ''], ['!', ['get', 'riding']]],
  });

  const picture = (id: string, source: string, size: unknown[]) => ({
    ...vehicleSymbol(id, source, {
      'icon-image': [
        'step', ['zoom'],
        ['concat', ['get', 'picture'], '-small'],
        LARGE_FROM_ZOOM, ['concat', ['get', 'picture'], '-large'],
      ],
      'icon-size': size as ExpressionSpecification,
      'icon-rotate': ['get', 'tilt'],
    }),
    minzoom: PICTURES_FROM_ZOOM,
  });
  map.addLayer(picture('bus-pictures', 'buses', BUS_SIZE));
  map.addLayer({
    id: 'bus-picture-routes', type: 'symbol', source: 'buses', minzoom: 13,
    layout: {
      visibility: 'none',
      'text-field': ['get', 'route'], 'text-font': FONT,
      'text-size': ['interpolate', ['linear'], ['zoom'], 13, 10, 17, 14],
      'text-anchor': 'bottom', 'text-offset': [0, -0.7],
      'text-allow-overlap': true, 'text-ignore-placement': true,
    },
    paint: { 'text-color': ['get', 'color'], 'text-halo-width': 1.5 },
  });
  for (const kind of ['skytrain', 'commuter', 'ferry'] as const) {
    map.addLayer({
      ...picture(`${kind}-pictures`, 'trains', TRAIN_SIZE[kind]),
      filter: ['==', ['get', 'kind'], kind],
    });
  }
  map.addLayer({
    id: 'listed-stops', type: 'circle', source: 'listed-stops',
    paint: { 'circle-radius': 7, 'circle-stroke-width': 3 },
  });
  map.addLayer({
    id: 'listed-stop-names', type: 'symbol', source: 'listed-stops', minzoom: 14,
    layout: { 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 12, 'text-anchor': 'left', 'text-offset': [1.1, 0], 'text-max-width': 12 },
    paint: { 'text-halo-width': 1.8 },
  });
  map.addLayer({
    id: 'position', type: 'circle', source: 'position',
    paint: { 'circle-radius': 8, 'circle-color': '#1a73ff', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 3 },
  });
  map.addLayer({
    id: 'chosen-stop', type: 'circle', source: 'chosen-stop',
    paint: { 'circle-radius': 15, 'circle-color': 'transparent', 'circle-stroke-width': 3 },
  });
  map.addLayer({
    id: 'selected', type: 'circle', source: 'selected',
    paint: { 'circle-radius': 24, 'circle-color': 'transparent', 'circle-stroke-width': 3 },
  });
  // On top, or trains would cover the numbers. Up close, the weather button takes over.
  map.addLayer({
    id: 'weather', type: 'symbol', source: 'weather', maxzoom: 12.5,
    layout: {
      'icon-image': ['concat', 'sky-', ['get', 'sky']], 'icon-anchor': 'right', 'icon-allow-overlap': true,
      'text-field': ['get', 'label'], 'text-font': FONT, 'text-size': 16, 'text-anchor': 'left', 'text-offset': [0.1, 0.05],
      'text-allow-overlap': true,
    },
    paint: { 'text-halo-width': 1.8 },
  });
}
