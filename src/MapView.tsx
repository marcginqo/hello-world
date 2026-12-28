import type { FeatureCollection, Point as GeoPoint } from 'geojson';
import { type ExpressionSpecification, GeoJSONSource, type SymbolLayerSpecification, Map as MapLibre, NavigationControl, Popup, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useEffect, useRef, useState } from 'react';
import type { Bus, LineStatus, NetworkResponse, Train } from '../shared/types.ts';
import { formatPacificTime } from '../shared/time.ts';
import { Fleet, type Placed } from './animate.ts';
import { AREAS, type AreaId } from './areas.ts';
import { SYSTEM_COLORS, SYSTEM_NAMES } from './systems.ts';
import {
  addPicture, busImage, busPictureOf, BUS_SIZE, LARGE_FROM_ZOOM, orient, PICTURES_FROM_ZOOM, trainImage, trainPictureOf, TRAIN_SIZE,
  type MarkerStyle,
} from './vehicles.ts';

setWorkerUrl(workerUrl);

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };
const FONT = ['Noto Sans Bold'];

interface Props {
  buses: Bus[];
  trains: Train[];
  lines: LineStatus[];
  hiddenLines: Set<string>;
  network: NetworkResponse | null;
  /** A new object each time an area is chosen, so choosing it again works. */
  area: { id: AreaId };
  markers: MarkerStyle;
}

const DOT_LAYERS = ['buses', 'trains'];
const DOT_DETAIL_LAYERS = ['bus-arrows', 'bus-routes'];
const PICTURE_LAYERS = ['bus-pictures', 'bus-picture-routes', 'skytrain-pictures', 'commuter-pictures'];
const CLICKABLE = ['buses', 'trains', 'bus-pictures', 'skytrain-pictures', 'commuter-pictures'];

type Selection = { kind: 'bus' | 'train'; id: string } | null;

function addArrow(map: MapLibre) {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.beginPath();
  ctx.moveTo(size / 2, 4);
  ctx.lineTo(size - 7, 21);
  ctx.lineTo(size / 2, 16);
  ctx.lineTo(7, 21);
  ctx.closePath();
  ctx.fill();
  map.addImage('vehicle-arrow', ctx.getImageData(0, 0, size, size), { sdf: true, pixelRatio: 2 });
}

function addLayers(map: MapLibre) {
  addArrow(map);
  for (const id of ['tracks', 'stations', 'buses', 'trains']) {
    map.addSource(id, { type: 'geojson', data: EMPTY });
  }
  map.addLayer({
    id: 'tracks', type: 'line', source: 'tracks',
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: {
      'line-color': ['get', 'color'],
      'line-width': ['interpolate', ['linear'], ['zoom'], 9, 2, 14, 5],
      'line-opacity': 0.55,
    },
  });
  map.addLayer({
    id: 'stations', type: 'circle', source: 'stations', minzoom: 10.5,
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 10.5, 2, 14, 5],
      'circle-color': '#fff', 'circle-stroke-color': '#3b4252', 'circle-stroke-width': 1.5,
    },
  });
  map.addLayer({
    id: 'station-names', type: 'symbol', source: 'stations', minzoom: 12,
    layout: {
      'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 12,
      'text-anchor': 'left', 'text-offset': [0.9, 0],
    },
    paint: { 'text-color': '#1b2330', 'text-halo-color': '#fff', 'text-halo-width': 1.5 },
  });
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
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 2.5, 11, 4, 14, 11],
      'circle-color': ['get', 'color'], 'circle-stroke-color': '#fff',
      'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 9, 0.5, 13, 1.5],
    },
  });
  map.addLayer({
    id: 'bus-routes', type: 'symbol', source: 'buses', minzoom: 13,
    layout: {
      'text-field': ['get', 'route'], 'text-font': FONT, 'text-size': 10,
      'text-allow-overlap': true, 'text-ignore-placement': true,
    },
    paint: { 'text-color': '#fff' },
  });
  // Hollow rings mark trains as estimates; solid dots are GPS reports.
  map.addLayer({
    id: 'trains', type: 'circle', source: 'trains',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 3.5, 11, 6, 14, 9],
      'circle-color': '#fff', 'circle-stroke-color': ['get', 'color'],
      'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 8, 2, 11, 3.5, 14, 5],
    },
  });

  const picture = (id: string, source: string, size: unknown[]): SymbolLayerSpecification => ({
    id, type: 'symbol', source, minzoom: PICTURES_FROM_ZOOM,
    layout: {
      visibility: 'none',
      'icon-image': [
        'step', ['zoom'],
        ['concat', ['get', 'picture'], '-small'],
        LARGE_FROM_ZOOM, ['concat', ['get', 'picture'], '-large'],
      ],
      'icon-size': size as ExpressionSpecification,
      'icon-rotate': ['get', 'tilt'],
      'icon-rotation-alignment': 'map',
      'icon-allow-overlap': true, 'icon-ignore-placement': true,
    },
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
    paint: { 'text-color': ['get', 'color'], 'text-halo-color': '#fff', 'text-halo-width': 1.5 },
  });
  for (const kind of ['skytrain', 'commuter'] as const) {
    map.addLayer({
      ...picture(`${kind}-pictures`, 'trains', TRAIN_SIZE[kind]),
      filter: ['==', ['get', 'kind'], kind],
    });
  }
}

const points = <T,>(
  items: T[],
  feature: (item: T) => { lon: number; lat: number; properties: Record<string, unknown> },
): FeatureCollection<GeoPoint> => ({
  type: 'FeatureCollection',
  features: items.map((item) => {
    const { lon, lat, properties } = feature(item);
    return { type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties };
  }),
});

/** Points a picture along its heading; a stopped vehicle keeps the way it last faced. */
function facing(headings: Map<string, number>, id: string, heading: number | null, image: string) {
  if (heading !== null) headings.set(id, heading);
  const { side, rotate } = orient(headings.get(id) ?? 90);
  return { picture: `${image}-${side}`, tilt: rotate };
}

function busFeature({ item, lon, lat, heading }: Placed<Bus>, headings: Map<string, number>) {
  const bearing = heading ?? item.bearing;
  return {
    lon, lat,
    properties: {
      id: item.id,
      route: item.route,
      color: SYSTEM_COLORS[item.system],
      ...facing(headings, item.id, bearing, busImage(item.system)),
      ...(bearing === null ? {} : { bearing }),
    },
  };
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Redraw about when a vehicle has moved half a pixel, so a zoomed-out map costs little. */
function frameInterval(map: MapLibre): number {
  if (reducedMotion()) return 5000;
  const metresPerPixel = (78_271 * Math.cos((49.2 * Math.PI) / 180)) / 2 ** map.getZoom();
  return Math.min(1000, Math.max(66, (metresPerPixel / 2 / 12) * 1000));
}

function goTo(map: MapLibre, id: AreaId) {
  const wide = window.innerWidth > 720;
  const padding = wide
    ? { left: 330, top: 20, right: 20, bottom: 20 }
    : { left: 10, top: 110, right: 10, bottom: 30 };
  const area = AREAS[id];
  if ('bounds' in area) map.fitBounds(area.bounds, { padding, duration: reducedMotion() ? 0 : 1500 });
  else map.flyTo({ center: area.center, zoom: area.zoom, padding: { left: 0, top: 0, right: 0, bottom: 0 }, offset: wide ? [155, 0] : [0, 30], duration: reducedMotion() ? 0 : 1500 });
}

function popupContent(title: string, rows: [string, string | null][]): HTMLElement {
  const root = document.createElement('div');
  const heading = document.createElement('h2');
  heading.textContent = title;
  const list = document.createElement('dl');
  for (const [label, value] of rows) {
    if (!value) continue;
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.textContent = label;
    dd.textContent = value;
    list.append(dt, dd);
  }
  root.append(heading, list);
  return root;
}

function busPopup(bus: Bus): HTMLElement {
  const age = Math.max(0, Math.round(Date.now() / 1000 - bus.reportedAt));
  return popupContent([bus.route, bus.headsign || bus.routeName].filter(Boolean).join(' ') || 'Route unknown', [
    ['Operator', SYSTEM_NAMES[bus.system]],
    ['Next stop', bus.nextStop],
    ['Speed', bus.speedKmh === null ? null : `${bus.speedKmh} km/h`],
    ['Seats', bus.occupancy],
    ['GPS report', age < 90 ? `${age} s ago` : `${Math.round(age / 60)} min ago`],
  ]);
}

function trainPopup(train: Train, lines: LineStatus[]): HTMLElement {
  return popupContent(`To ${train.headsign}`, [
    ['Line', lines.find((l) => l.id === train.lineId)?.name ?? null],
    ['Next station', train.nextStation],
    ['Scheduled', formatPacificTime(train.nextArrival)],
    ['Position', 'Estimated from the timetable'],
  ]);
}

export function MapView({ buses, trains, lines, hiddenLines, network, area, markers }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibre | null>(null);
  const [failed, setFailed] = useState(false);
  const [selection, setSelection] = useState<Selection>(null);
  const popup = useRef<Popup | null>(null);
  const busFleet = useRef(new Fleet<Bus>());
  const trainFleet = useRef(new Fleet<Train>());
  const selected = useRef<Selection>(null);
  const lineById = useRef(new Map<string, LineStatus>());
  const headings = useRef(new Map<string, number>());
  selected.current = selection;
  lineById.current = new Map(lines.map((l) => [l.id, l]));

  useEffect(() => {
    let instance: MapLibre;
    try {
      instance = new MapLibre({
        container: container.current!,
        style: 'https://tiles.openfreemap.org/styles/positron',
        center: AREAS.vancouver.center,
        zoom: AREAS.vancouver.zoom,
        // Moving labels are redrawn constantly; fading them would make them flicker.
        fadeDuration: 0,
        maxZoom: 19,
        maxBounds: [[-125, 48.2], [-120, 50.4]],
      });
    } catch {
      setFailed(true);
      return;
    }
    instance.addControl(new NavigationControl({ visualizePitch: false }), 'top-right');
    instance.on('load', () => {
      addLayers(instance);
      setMap(instance);
    });
    instance.on('click', (e) => {
      if (!instance.getLayer('trains')) return;
      // A few pixels of slack, so small dots are easy to tap.
      const { x, y } = e.point;
      const hit = instance.queryRenderedFeatures([[x - 6, y - 6], [x + 6, y + 6]], { layers: CLICKABLE })[0];
      setSelection(
        hit ? { kind: hit.source === 'trains' ? 'train' : 'bus', id: hit.properties.id } : null,
      );
    });
    for (const layer of CLICKABLE) {
      instance.on('mouseenter', layer, () => (instance.getCanvas().style.cursor = 'pointer'));
      instance.on('mouseleave', layer, () => (instance.getCanvas().style.cursor = ''));
    }
    return () => instance.remove();
  }, []);

  useEffect(() => {
    if (!map || !network) return;
    const visible = (id: string) => !hiddenLines.has(id);
    map.getSource<GeoJSONSource>('tracks')?.setData({
      type: 'FeatureCollection',
      features: network.tracks.filter((t) => visible(t.lineId)).map((t) => ({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: t.coordinates },
        properties: { color: t.color },
      })),
    });
    map.getSource<GeoJSONSource>('stations')?.setData(
      points(
        network.stations.filter((s) => s.lineIds.some(visible)),
        ({ name, lon, lat }) => ({ lon, lat, properties: { name } }),
      ),
    );
  }, [map, network, hiddenLines]);

  // One loop moves both kinds of vehicle and the open popup.
  const redraw = useRef(() => {});
  useEffect(() => {
    if (!map) return;
    let frame = 0;
    let last = -Infinity;
    const draw = (now: number) => {
      last = now;
      const bounds = map.getBounds();
      const sw = bounds.getSouthWest();
      const ne = bounds.getNorthEast();
      const marginX = (ne.lng - sw.lng) / 4;
      const marginY = (ne.lat - sw.lat) / 4;
      const inView = (p: { lon: number; lat: number }) =>
        p.lon > sw.lng - marginX && p.lon < ne.lng + marginX &&
        p.lat > sw.lat - marginY && p.lat < ne.lat + marginY;
      const buses = busFleet.current.at(now);
      const trains = trainFleet.current.at(now);
      map.getSource<GeoJSONSource>('buses')?.setData(points(buses.filter(inView), (bus) => busFeature(bus, headings.current)));
      map.getSource<GeoJSONSource>('trains')?.setData(
        points(trains.filter(inView), ({ item, lon, lat, heading }) => {
          const line = lineById.current.get(item.lineId);
          return {
            lon, lat,
            properties: {
              id: item.id,
              color: line?.color ?? '#666',
              kind: line?.kind ?? 'skytrain',
              ...facing(headings.current, item.id, heading, trainImage(item.lineId)),
            },
          };
        }),
      );
      const s = selected.current;
      const at = s && (s.kind === 'bus' ? buses : trains).find((v) => v.item.id === s.id);
      if (at) popup.current?.setLngLat([at.lon, at.lat]);
    };
    const loop = (now: number) => {
      const gliding = busFleet.current.gliding(now) || trainFleet.current.gliding(now);
      if (now - last >= (gliding ? Math.min(100, frameInterval(map)) : frameInterval(map))) draw(now);
      frame = requestAnimationFrame(loop);
    };
    redraw.current = () => draw(performance.now());
    const onMove = () => redraw.current();
    map.on('moveend', onMove);
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      map.off('moveend', onMove);
      redraw.current = () => {};
    };
  }, [map]);

  useEffect(() => {
    busFleet.current.update(buses, performance.now(), reducedMotion() ? 0 : 3000);
    redraw.current();
  }, [buses]);

  useEffect(() => {
    trainFleet.current.update(trains, performance.now(), reducedMotion() ? 0 : 3000);
    redraw.current();
  }, [trains]);

  useEffect(() => {
    if (!map) return;
    for (const system of ['translink', 'bctransit'] as const) {
      void addPicture(map, busImage(system), busPictureOf(system));
    }
  }, [map]);

  const lineKey = lines.map((l) => l.id).join();
  useEffect(() => {
    if (!map) return;
    for (const line of lineById.current.values()) {
      void addPicture(map, trainImage(line.id), trainPictureOf(line));
    }
  }, [map, lineKey]);

  useEffect(() => {
    if (!map) return;
    const show = (ids: string[], visible: boolean) =>
      ids.forEach((id) => map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none'));
    show(DOT_DETAIL_LAYERS, markers === 'dots');
    // Zoomed far out, pictures would be specks, so dots take over there.
    for (const id of DOT_LAYERS) map.setLayerZoomRange(id, 0, markers === 'dots' ? 24 : PICTURES_FROM_ZOOM);
    show(PICTURE_LAYERS, markers === 'pictures');
  }, [map, markers]);

  // Forget vehicles that have left, so an all-day tab doesn't collect them.
  useEffect(() => {
    const present = new Set([...buses, ...trains].map((v) => v.id));
    for (const id of headings.current.keys()) if (!present.has(id)) headings.current.delete(id);
  }, [buses, trains]);

  const firstArea = useRef(area);
  useEffect(() => {
    if (map && area !== firstArea.current) goTo(map, area.id);
  }, [map, area]);

  useEffect(() => {
    if (!map || !selection) return;
    const instance = new Popup({ closeOnClick: false, offset: 14, maxWidth: '280px' });
    const close = () => setSelection(null);
    instance.on('close', close);
    popup.current = instance;
    return () => {
      instance.off('close', close);
      instance.remove();
      popup.current = null;
    };
  }, [map, selection]);

  // Refresh the open popup with each update; close it once the vehicle is gone.
  useEffect(() => {
    if (!map || !selection || !popup.current) return;
    const vehicle = (selection.kind === 'bus' ? buses : trains).find((v) => v.id === selection.id);
    if (!vehicle) {
      setSelection(null);
      return;
    }
    popup.current.setDOMContent(
      selection.kind === 'bus' ? busPopup(vehicle as Bus) : trainPopup(vehicle as Train, lines),
    );
    if (!popup.current.isOpen()) popup.current.setLngLat([vehicle.lon, vehicle.lat]).addTo(map);
  }, [map, selection, buses, trains, lines]);

  return (
    <>
      <div ref={container} className="map" role="region" aria-label="Map of live vehicles" />
      {failed && <p className="map-error">This browser can't draw the map. It needs WebGL turned on.</p>}
    </>
  );
}
