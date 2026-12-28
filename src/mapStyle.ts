import type { ExpressionSpecification, LayerSpecification, Map as MapLibre, StyleSpecification } from 'maplibre-gl';
import type { Theme } from './theme.ts';

/** Own colours over OpenFreeMap's data, quiet enough for the moving vehicles to stand out. */
const PALETTES = {
  night: {
    ground: '#141b2b',
    park: '#16302c',
    water: '#0b2a40',
    path: '#253048',
    road: '#35435f',
    mainRoad: '#465677',
    motorway: '#566890',
    asphalt: '#3b4a6b',
    runway: '#354363',
    rail: '#46557a',
    flat: '#1f293f',
    text: '#c3cde2',
    minorText: '#93a1c0',
    halo: '#0e1422',
    waterText: '#5f8fb3',
    buildings: ['#202a40', '#25314a', '#2f3d5b', '#3a4a6c'],
    sky: ['#0b1220', '#24304c', '#1a2338'],
    light: '#dfe8ff',
  },
  day: {
    ground: '#e7e9e3',
    park: '#c9dfbc',
    water: '#9dc9e2',
    path: '#d6d5cb',
    road: '#fbfbf8',
    mainRoad: '#ffffff',
    motorway: '#f5dfa9',
    /** Roads close up, where plain white would glare. */
    asphalt: '#bfc4cb',
    runway: '#d2d6da',
    rail: '#b3b8c2',
    flat: '#d9d8d1',
    text: '#26324b',
    minorText: '#56617a',
    halo: '#ffffff',
    waterText: '#33698a',
    buildings: ['#d8d5cc', '#d3d2cd', '#c8ccd3', '#bcc5d2'],
    sky: ['#7db9e8', '#d6e8f3', '#e3ebee'],
    light: '#ffffff',
  },
} satisfies Record<Theme, Record<string, string | string[]>>;

/** Layers for tracks and routes go beneath this one. */
export const BUILDINGS = 'buildings-3d';

/** Line width that follows the ground: `metres` wide once zoomed in, never thinner than `min`. */
const width = (min: number, metres: number): ExpressionSpecification => [
  'interpolate', ['exponential', 2], ['zoom'],
  10, min * 0.4, 14, min, 16, Math.max(min * 1.5, metres / 0.78), 20, metres / 0.0488,
];

const road = (id: string, classes: string[], color: string, near: string, size: ExpressionSpecification, minzoom: number): LayerSpecification => ({
  id, type: 'line', source: 'map', 'source-layer': 'transportation', minzoom,
  filter: ['match', ['get', 'class'], classes, true, false],
  layout: { 'line-cap': 'round', 'line-join': 'round' },
  paint: { 'line-color': ['interpolate', ['linear'], ['zoom'], 16, color, 18, near], 'line-width': size },
});

const NAME: ExpressionSpecification = ['coalesce', ['get', 'name:latin'], ['get', 'name']];

export function mapStyle(theme: Theme): StyleSpecification {
  const C = PALETTES[theme];
  return {
    version: 8,
    sources: { map: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    light: { anchor: 'map', position: [1.3, 215, 40], color: C.light, intensity: 0.3 },
    sky: {
      'sky-color': C.sky[0]!, 'horizon-color': C.sky[1]!, 'fog-color': C.sky[2]!,
      'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.75,
    },
    layers: [
      { id: 'ground', type: 'background', paint: { 'background-color': C.ground } },
      {
        id: 'green', type: 'fill', source: 'map', 'source-layer': 'landcover',
        filter: ['match', ['get', 'class'], ['wood', 'grass'], true, false],
        paint: { 'fill-color': C.park, 'fill-opacity': 0.8 },
      },
      { id: 'parks', type: 'fill', source: 'map', 'source-layer': 'park', paint: { 'fill-color': C.park, 'fill-opacity': 0.6 } },
      { id: 'water', type: 'fill', source: 'map', 'source-layer': 'water', paint: { 'fill-color': C.water } },
      { id: 'streams', type: 'line', source: 'map', 'source-layer': 'waterway', minzoom: 11, paint: { 'line-color': C.water, 'line-width': 1.5 } },
      {
        id: 'runways', type: 'line', source: 'map', 'source-layer': 'aeroway', minzoom: 10,
        filter: ['match', ['get', 'class'], ['runway', 'taxiway'], true, false],
        paint: { 'line-color': C.runway, 'line-width': width(1.5, 30) },
      },
      {
        id: 'building-shapes', type: 'fill', source: 'map', 'source-layer': 'building', minzoom: 13, maxzoom: 14.5,
        paint: { 'fill-color': C.flat },
      },
      road('paths', ['path', 'track'], C.path, C.path, width(0.4, 2), 14.5),
      road('streets', ['minor', 'service'], C.road, C.asphalt, width(0.8, 7), 12),
      road('main-roads', ['primary', 'secondary', 'tertiary', 'trunk'], C.mainRoad, C.asphalt, width(1.6, 12), 8),
      road('motorways', ['motorway'], C.motorway, C.asphalt, width(2.2, 13), 6),
      road('rails', ['rail', 'transit'], C.rail, C.rail, width(0.7, 1.6), 11),
      {
        id: BUILDINGS, type: 'fill-extrusion', source: 'map', 'source-layer': 'building', minzoom: 14.5,
        filter: ['!=', ['get', 'hide_3d'], true],
        paint: {
          'fill-extrusion-color': [
            'interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 6],
            0, C.buildings[0]!, 30, C.buildings[1]!, 100, C.buildings[2]!, 200, C.buildings[3]!,
          ],
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': 0.92,
        },
      },
      {
        id: 'street-names', type: 'symbol', source: 'map', 'source-layer': 'transportation_name', minzoom: 13.5,
        layout: {
          'symbol-placement': 'line', 'text-field': NAME, 'text-font': ['Noto Sans Regular'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 13.5, 10, 18, 15],
        },
        paint: { 'text-color': C.minorText, 'text-halo-color': C.halo, 'text-halo-width': 1.5 },
      },
      {
        id: 'water-names', type: 'symbol', source: 'map', 'source-layer': 'water_name',
        layout: { 'text-field': NAME, 'text-font': ['Noto Sans Italic'], 'text-size': 12, 'text-max-width': 7 },
        paint: { 'text-color': C.waterText, 'text-halo-color': C.halo, 'text-halo-width': 1 },
      },
      {
        id: 'places', type: 'symbol', source: 'map', 'source-layer': 'place', maxzoom: 15,
        filter: ['match', ['get', 'class'], ['city', 'town', 'village', 'suburb'], true, false],
        layout: {
          'text-field': NAME, 'text-font': ['Noto Sans Regular'], 'text-max-width': 8,
          'text-size': ['match', ['get', 'class'], 'city', 16, 'town', 14, 12],
          'symbol-sort-key': ['get', 'rank'],
        },
        paint: { 'text-color': C.text, 'text-halo-color': C.halo, 'text-halo-width': 1.5 },
      },
    ],
  };
}

/** Recolours a map that is already showing, keeping its layers and view. */
export function recolor(map: MapLibre, theme: Theme) {
  const { layers, sky, light } = mapStyle(theme);
  for (const { id, paint } of layers) {
    for (const [name, value] of Object.entries(paint ?? {})) map.setPaintProperty(id, name as never, value as never);
  }
  map.setSky(sky!);
  map.setLight(light!);
}
