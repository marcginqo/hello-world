import type { FeatureCollection, Point as GeoPoint } from 'geojson';
import { AttributionControl, GeoJSONSource, LngLat, LngLatBounds, Map as MapLibre, NavigationControl, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { type RefObject, useEffect, useRef, useState } from 'react';
import type { Bus, Closure, LineStatus, NetworkResponse, Train, TripResponse, WeatherPlace } from '../shared/types.ts';
import { along, Fleet, headingBetween, type Placed, trailing } from './animate.ts';
import { area as areaOf, type AreaId } from './areas.ts';
import { type CameraMode, type CameraState, currentCamera, mix, offset, rideCamera, turn } from './camera.ts';
import { fly, type Flight, type FlyControls, look, takeOff } from './fly.ts';
import type { FlyStatus } from './FlyControls.tsx';
import { addColorImages, addLayers, EMPTY, MODELS_FROM_ZOOM, hideRadar, recolorLayers, showMarkers, showRadar } from './layers.ts';
import { BUILDINGS, mapStyle, recolor } from './mapStyle.ts';
import { COUPLING, LENGTHS, type ModelKind } from './models.ts';
import { nextStopIndex } from './describe.ts';
import { addSkyImages } from './sky.ts';
import { BUS_KINDS, type BusKind, busColor, busKind, lineColor, textOn } from './systems.ts';
import type { Radar } from './useRadar.ts';
import type { Theme } from './theme.ts';
import { type Car, VehicleLayer } from './VehicleLayer.ts';
import {
  addPicture, busImage, busPictureOf, type MarkerStyle, orient, trainImage, trainPictureOf,
} from './vehicles.ts';

setWorkerUrl(workerUrl);

export interface VehicleRef {
  kind: 'bus' | 'train';
  id: string;
}

export type MapItem =
  | { kind: 'closure' | 'weather'; id: string }
  | { kind: 'stop'; id: string; lon: number; lat: number; zoomIn?: boolean };

interface Props {
  buses: Bus[];
  trains: Train[];
  lines: LineStatus[];
  hiddenLines: Set<string>;
  network: NetworkResponse | null;
  /** A new object each time an area is chosen, so choosing it again works. */
  area: { id: AreaId };
  markers: MarkerStyle;
  theme: Theme;
  selected: VehicleRef | null;
  onSelect: (vehicle: VehicleRef | null) => void;
  closures: Closure[];
  weather: WeatherPlace[];
  /** The rain to lay over the map. */
  radar: Radar['picture'];
  /** Whether the user is looking at the rain, which takes an overview. */
  radarOpen: boolean;
  /** The stop to ring on the map. */
  stop: { lon: number; lat: number; zoomIn?: boolean } | null;
  /** Stops in the list on screen, and where the user is. */
  listed: { id: string; name: string; lon: number; lat: number }[];
  position: { lon: number; lat: number } | null;
  /** `count` goes up when the map should go to the user; `opening` if that is only because the app opened. */
  locate: { count: number; opening: boolean };
  /** A card covers the lower part of the map. */
  cardOpen: boolean;
  /** What was tapped besides vehicles, or null when the tap hit nothing. */
  onSelectItem: (item: MapItem | null) => void;
  /** The middle of the map, after the user moved it. */
  onCenter: (center: { lon: number; lat: number }) => void;
  /** Route and stops of the vehicle that is selected or ridden. */
  trip: TripResponse | null;
  /** Counts up when the user asks to see that whole route. */
  routeRequest: number;
  ride: VehicleRef | null;
  camera: CameraMode;
  flying: boolean;
  flyControls: RefObject<FlyControls>;
  onFlyStatus: (status: FlyStatus) => void;
  /** Counts up when the user asks to ride whatever is nearby. */
  rideRequest: number;
  onRide: (vehicle: VehicleRef | null) => void;
  onRideEnded: () => void;
  onNothingToRide: () => void;
  onRideSpeed: (kmh: number) => void;
}

const TRAIN_CARS: Record<LineStatus['kind'], ModelKind[]> = {
  ferry: ['seabus'],
  skytrain: ['skytrain', 'skytrain', 'skytrain', 'skytrain'],
  commuter: ['locomotive', 'coach', 'coach', 'coach', 'coach'],
};
const PLACES = new Set(['city', 'town', 'village', 'suburb', 'quarter', 'neighbourhood']);
const SERVICE_AREA = new LngLatBounds([-123.6, 48.9], [-121.2, 49.6]);
const AREA_CENTER: [number, number] = [-122.7, 49.2];
/** Close enough to find your own neighbourhood, far enough to see showers coming. */
const RADAR_ZOOM = 9;
const THEMES: Theme[] = ['day', 'night'];
const TILT = 55;
const FREE_MAX_PITCH = 70;
const GESTURES = [
  'dragPan', 'scrollZoom', 'touchZoomRotate', 'dragRotate', 'doubleClickZoom', 'touchPitch', 'keyboard', 'boxZoom',
] as const;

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

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const metresPerPixel = (zoom: number) => (78_271 * Math.cos((49.2 * Math.PI) / 180)) / 2 ** zoom;

/** Redraw about when a vehicle has moved half a pixel, so a zoomed-out map costs little. */
const frameInterval = (map: MapLibre) =>
  reducedMotion() ? 5000 : Math.min(1000, Math.max(66, (metresPerPixel(map.getZoom()) / 2 / 12) * 1000));

/** Name of the closest neighbourhood or town in the map data around the view. */
function nearestPlace(map: MapLibre, lon: number, lat: number): string | null {
  let best: string | null = null;
  let bestDistance = Infinity;
  for (const { geometry, properties } of map.querySourceFeatures('map', { sourceLayer: 'place' })) {
    if (geometry.type !== 'Point' || !PLACES.has(properties.class)) continue;
    const [x, y] = geometry.coordinates as [number, number];
    const distance = Math.hypot((x - lon) * 0.65, y - lat);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = properties['name:latin'] ?? properties.name ?? best;
    }
  }
  return best;
}

function goTo(map: MapLibre, id: AreaId, markers: MarkerStyle) {
  const wide = window.innerWidth > 720;
  const duration = reducedMotion() ? 0 : 1500;
  const { close, view } = areaOf(id);
  if ('bounds' in view) {
    const padding = wide
      ? { left: 330, top: 20, right: 20, bottom: 20 }
      : { left: 10, top: 110, right: 10, bottom: 90 };
    map.fitBounds(view.bounds, { padding, duration, pitch: 0, bearing: 0 });
    return;
  }
  const near = markers === '3d' && close;
  map.flyTo({
    ...(near || view), pitch: near ? TILT : 0, bearing: near ? 30 : 0, duration,
    offset: wide ? [155, 0] : [0, 20],
  });
}

export function MapView(props: Props) {
  const { buses, trains, lines, hiddenLines, network, area, markers, theme, closures, weather, radar, radarOpen, stop, listed, position, locate, selected, trip, routeRequest, ride, camera, flying, rideRequest } = props;
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibre | null>(null);
  const [failed, setFailed] = useState(false);
  const busFleet = useRef(new Fleet<Bus>());
  const trainFleet = useRef(new Fleet<Train>());
  const headings = useRef(new Map<string, number>());
  const lineById = useRef(new Map<string, LineStatus>());
  lineById.current = new Map(lines.map((l) => [l.id, l]));
  /** The latest props, for the animation loop and map events. */
  const live = useRef(props);
  live.current = props;

  const find = ({ kind, id }: VehicleRef, now: number): Placed<Bus | Train> | undefined =>
    (kind === 'bus' ? busFleet : trainFleet).current.find(id, now);

  /** Which way a vehicle faces; a stopped one keeps the way it last faced. */
  const facing = (p: Placed<Bus | Train>): number => {
    const { item } = p;
    let heading = p.heading ?? ('bearing' in item ? item.bearing : null);
    if (heading === null && !headings.current.has(item.id) && item.path.length > 3) {
      // Not moved yet: look where the route goes next.
      const n = item.path.length;
      heading = headingBetween(p.lon, p.lat, item.path[n - 2]!, item.path[n - 1]!);
    }
    if (heading !== null) headings.current.set(item.id, heading);
    return headings.current.get(item.id) ?? 90;
  };

  /** Points at distances behind the front of a vehicle, on the track it came along. */
  const pointsBehind = (p: Placed<Bus | Train>, metres: number[]) => {
    const { item, seconds, shiftLon, shiftLat } = p;
    const path = item.path.length >= 3 ? item.path : [0, item.lon, item.lat];
    return trailing(path, seconds, metres, facing(p)).map((at) => ({ lon: at.lon + shiftLon, lat: at.lat + shiftLat }));
  };

  const carsOf = (p: Placed<Bus | Train>, scale: number): Car[] => {
    const { item } = p;
    const line = 'lineId' in item ? lineById.current.get(item.lineId) : undefined;
    if ('lineId' in item && !line) return [];
    const kinds: ModelKind[] = line ? TRAIN_CARS[line.kind] : ['bus'];
    const { theme } = live.current;
    const color = line ? lineColor(line.color, theme) : busColor(busKind(item as Bus), theme);
    let front = 0;
    // Each car rests on two points near its ends, so trains bend around curves.
    const rests = kinds.flatMap((kind) => {
      const length = LENGTHS[kind];
      const pair = [front + length * 0.15, front + length * 0.85];
      front += length + COUPLING;
      return pair.map((metres) => metres * scale);
    });
    const at = pointsBehind(p, rests);
    return kinds.map((kind, i) => {
      const a = at[i * 2]!;
      const b = at[i * 2 + 1]!;
      return {
        kind, color, scale, theme,
        front: i === 0, back: i === kinds.length - 1,
        lon: (a.lon + b.lon) / 2, lat: (a.lat + b.lat) / 2,
        heading: headingBetween(b.lon, b.lat, a.lon, a.lat) ?? facing(p),
      };
    });
  };

  useEffect(() => {
    let instance: MapLibre;
    const start = areaOf('vancouver');
    const near = live.current.markers === '3d';
    const view = near ? start.close! : (start.view as { center: [number, number]; zoom: number });
    try {
      instance = new MapLibre({
        container: container.current!,
        style: mapStyle(live.current.theme),
        ...view,
        pitch: near ? TILT : 0,
        bearing: near ? 30 : 0,
        // Moving labels are redrawn constantly; fading them would make them flicker.
        fadeDuration: 0,
        attributionControl: false,
        maxZoom: 20,
        maxPitch: FREE_MAX_PITCH,
        maxBounds: [[-125, 48.2], [-120, 50.4]],
        canvasContextAttributes: { antialias: true },
      });
    } catch {
      setFailed(true);
      return;
    }
    instance.addControl(new NavigationControl({ visualizePitch: true }), 'top-right');
    // On a phone the bottom edge is for the cards, so the credits go under the zoom buttons.
    instance.addControl(new AttributionControl({ compact: true }), window.innerWidth > 720 ? 'bottom-right' : 'top-right');
    // Shown in full at first, then folded into the "i" button.
    const foldCredits = setTimeout(() => {
      const credits = instance.getContainer().querySelector('.maplibregl-ctrl-attrib');
      credits?.classList.remove('maplibregl-compact-show');
      credits?.removeAttribute('open');
    }, 6000);

    const models = new VehicleLayer(() => {
      const { markers, ride, camera, flying } = live.current;
      if (markers !== '3d' && !ride && !flying) return [];
      if (instance.getZoom() < MODELS_FROM_ZOOM) return [];
      const now = performance.now();
      // Slightly oversized from a distance, true size up close.
      const scale = ride ? 1 : Math.min(3, Math.max(1, (22 * metresPerPixel(instance.getZoom())) / 12));
      const center = instance.getCenter();
      const near = (p: { lon: number; lat: number }) =>
        Math.abs(p.lon - center.lng) < 0.035 && Math.abs(p.lat - center.lat) < 0.023;
      // Trains here often run in tunnels under the street, so don't drive one through the buses above.
      const train = ride?.kind === 'train' ? trainFleet.current.find(ride.id, now) : undefined;
      const inTheWay = (p: { item: Bus | Train; lon: number; lat: number }) =>
        train !== undefined && 'system' in p.item &&
        Math.hypot((p.lon - train.lon) * 0.65, p.lat - train.lat) * 111_320 < 90;
      return [...busFleet.current.at(now), ...trainFleet.current.at(now)]
        .filter((p) => near(p) && !(camera === 'cab' && ride?.id === p.item.id) && !inTheWay(p))
        .flatMap((p) => carsOf(p, scale));
    });

    instance.on('load', () => {
      addLayers(instance, models);
      setMap(instance);
    });

    /** The vehicle nearest to a point on screen, within easy tapping distance. */
    const vehicleAt = (x: number, y: number, reach: number) => {
      const now = performance.now();
      const bounds = instance.getBounds();
      let best = null as VehicleRef | null;
      let bestDistance = reach;
      const check = (kind: VehicleRef['kind'], placed: Placed<Bus | Train>[]) => {
        for (const p of placed) {
          if (!bounds.contains([p.lon, p.lat])) continue;
          const at = instance.project([p.lon, p.lat]);
          const distance = Math.hypot(at.x - x, at.y - y);
          if (distance < bestDistance) {
            bestDistance = distance;
            best = { kind, id: p.item.id };
          }
        }
      };
      check('train', trainFleet.current.at(now));
      check('bus', busFleet.current.at(now));
      return { vehicle: best, distance: bestDistance };
    };
    /** The nearest stop or station to tap, unless a vehicle is nearer still. */
    const stopAt = (x: number, y: number, reach: number, within: number): MapItem | null => {
      if (!instance.getLayer('route-stops')) return null;
      let best: MapItem | null = null;
      let bestDistance = within;
      const box: [[number, number], [number, number]] = [[x - reach, y - reach], [x + reach, y + reach]];
      for (const { geometry, properties } of instance.queryRenderedFeatures(box, { layers: ['route-stops', 'listed-stops', 'stations'] })) {
        if (geometry.type !== 'Point') continue;
        const [lon, lat] = geometry.coordinates as [number, number];
        const at = instance.project([lon, lat]);
        const distance = Math.hypot(at.x - x, at.y - y);
        if (distance >= bestDistance) continue;
        bestDistance = distance;
        best = { kind: 'stop', id: String(properties.id), lon, lat };
      }
      return best;
    };
    instance.on('click', (e) => {
      if (live.current.ride) return;
      const { x, y } = e.point;
      const { vehicle, distance } = vehicleAt(x, y, 24);
      const stop = stopAt(x, y, 16, distance);
      if (stop) {
        // The vehicle stays selected, so its route and other stops stay in view.
        live.current.onSelectItem(stop);
        return;
      }
      const item = !vehicle && instance.getLayer('weather')
        ? instance.queryRenderedFeatures([[x - 10, y - 10], [x + 10, y + 10]], {
            layers: ['weather', 'closure-signs', 'closures', 'closure-areas'],
          })[0]
        : undefined;
      live.current.onSelect(vehicle);
      live.current.onSelectItem(item
        ? { kind: item.layer.id === 'weather' ? 'weather' : 'closure', id: String(item.properties.id) }
        : null);
    });
    instance.on('mousemove', (e) => {
      const { x, y } = e.point;
      const over = !live.current.ride && (vehicleAt(x, y, 14).vehicle || stopAt(x, y, 8, 14));
      instance.getCanvas().style.cursor = over ? 'pointer' : '';
    });

    instance.on('moveend', () => {
      if (live.current.ride || live.current.flying) return;
      const { lng, lat } = instance.getCenter();
      live.current.onCenter({ lon: lng, lat });
    });

    // Lean into the city when zooming in to street level, and flatten on the way out.
    let zoomBefore = instance.getZoom();
    instance.on('zoomend', () => {
      const zoom = instance.getZoom();
      const crossed = (level: number) => (zoomBefore < level) !== (zoom < level);
      const { markers, ride, flying } = live.current;
      if (!ride && !flying && markers === '3d' && !instance.isMoving()) {
        if (zoom >= 15.2 && crossed(15.2) && instance.getPitch() < 10) instance.easeTo({ pitch: TILT, duration: 700 });
        if (zoom < 14 && crossed(14) && instance.getPitch() > 0) instance.easeTo({ pitch: 0, bearing: 0, duration: 700 });
      }
      zoomBefore = zoom;
    });
    return () => {
      clearTimeout(foldCredits);
      instance.remove();
    };
  }, []);

  useEffect(() => {
    if (!map || !network) return;
    const visible = (id: string) => !hiddenLines.has(id);
    map.getSource<GeoJSONSource>('tracks')?.setData({
      type: 'FeatureCollection',
      features: network.tracks.filter((t) => visible(t.lineId)).map((t) => ({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: t.coordinates },
        properties: { color: lineColor(t.color, theme) },
      })),
    });
    map.getSource<GeoJSONSource>('stations')?.setData(
      points(
        network.stations.filter((s) => s.lineIds.some(visible)),
        ({ id, name, lon, lat }) => ({ lon, lat, properties: { id, name } }),
      ),
    );
  }, [map, network, hiddenLines, theme]);

  useEffect(() => {
    if (!map) return;
    map.getSource<GeoJSONSource>('closures')?.setData({
      type: 'FeatureCollection',
      features: closures.flatMap(({ id, kind, line }) => (line ? [{
        type: 'Feature' as const, geometry: { type: 'LineString' as const, coordinates: line }, properties: { id, kind },
      }] : [])),
    });
    map.getSource<GeoJSONSource>('closure-areas')?.setData({
      type: 'FeatureCollection',
      features: closures.flatMap(({ id, kind, area }) => (area ? [{
        type: 'Feature' as const, geometry: { type: 'MultiPolygon' as const, coordinates: area }, properties: { id, kind },
      }] : [])),
    });
    map.getSource<GeoJSONSource>('closure-signs')?.setData(
      points(closures, ({ id, kind, area, lon, lat }) => ({
        // City streets only get signs once zoomed in, or they would bury the map.
        lon, lat, properties: { id, kind, from: !area ? 0 : kind === 'closed' ? 12 : 14 },
      })),
    );
  }, [map, closures]);

  useEffect(() => {
    if (!map) return;
    let cancelled = false;
    addSkyImages(map).then(() => {
      if (cancelled) return;
      map.getSource<GeoJSONSource>('weather')?.setData(
        points(weather, ({ id, sky, temperature, lon, lat }) => ({ lon, lat, properties: { id, sky, label: `${temperature}°` } })),
      );
    }, () => {});
    return () => {
      cancelled = true;
    };
  }, [map, weather]);

  // One loop moves the vehicles, their labels, the selection ring and the camera.
  const redraw = useRef(() => {});
  const flight = useRef<Flight | null>(null);
  const blend = useRef<{ from: CameraState; startedAt: number } | null>(null);
  useEffect(() => {
    if (!map) return;
    let frame = 0;
    let lastLabels = -Infinity;
    let lastModels = -Infinity;
    let lastSpeed = -Infinity;
    let lastFrame = performance.now();
    let lastPlace = -Infinity;
    let place: string | null = null;
    let rideHeading: number | null = null;
    let rideId: string | null = null;

    const drawLabels = (now: number) => {
      lastLabels = now;
      const { ride, selected, theme } = live.current;
      const bounds = map.getBounds();
      const sw = bounds.getSouthWest();
      const ne = bounds.getNorthEast();
      const marginX = (ne.lng - sw.lng) / 4;
      const marginY = (ne.lat - sw.lat) / 4;
      const inView = (p: { lon: number; lat: number }) =>
        p.lon > sw.lng - marginX && p.lon < ne.lng + marginX &&
        p.lat > sw.lat - marginY && p.lat < ne.lat + marginY;
      const feature = (p: Placed<Bus | Train>, image: string, color: string, extra: Record<string, unknown>) => {
        const heading = facing(p);
        const { side, rotate } = orient(heading);
        return {
          lon: p.lon, lat: p.lat,
          properties: {
            color, facing: heading, picture: `${image}-${side}`, tilt: rotate,
            riding: ride?.id === p.item.id, ...extra,
          },
        };
      };
      map.getSource<GeoJSONSource>('buses')?.setData(
        points(busFleet.current.at(now).filter(inView), (p) => {
          const bearing = p.heading ?? p.item.bearing;
          const kind = busKind(p.item);
          const color = busColor(kind, theme);
          return feature(p, busImage(kind, theme), color, {
            route: p.item.route, ink: textOn(color), ...(bearing === null ? {} : { bearing }),
          });
        }),
      );
      map.getSource<GeoJSONSource>('trains')?.setData(
        points(trainFleet.current.at(now).filter(inView), (p) => {
          const line = lineById.current.get(p.item.lineId);
          return feature(p, trainImage(p.item.lineId, theme), lineColor(line?.color, theme), { kind: line?.kind ?? 'skytrain' });
        }),
      );
      const at = selected && find(selected, now);
      map.getSource<GeoJSONSource>('selected')?.setData(
        points(at ? [at] : [], ({ lon, lat }) => ({ lon, lat, properties: {} })),
      );
    };

    const follow = (now: number, dt: number) => {
      const { ride, camera } = live.current;
      if (!ride) {
        rideId = null;
        return;
      }
      const p = find(ride, now);
      if (!p) return;
      const line = 'lineId' in p.item ? lineById.current.get(p.item.lineId) : undefined;
      const long = 'lineId' in p.item;
      const half = !long ? 6 : line?.kind === 'commuter' ? 60 : 34;
      const [front, middle, rear] = pointsBehind(p, [0, long ? 20 : 8, half]) as [Point, Point, Point];
      const heading = headingBetween(middle.lon, middle.lat, front.lon, front.lat) ?? facing(p);
      if (rideId !== ride.id || rideHeading === null) rideHeading = heading;
      rideId = ride.id;
      // Ease through corners instead of snapping to each bend in the route.
      rideHeading += turn(rideHeading, heading) * (1 - Math.exp(-dt / 600));
      const at = camera === 'cab' ? front : rear;
      moveCamera(rideCamera(map, camera, { ...at, heading: rideHeading, long }, now), now);
      if (now - lastSpeed > 500) {
        lastSpeed = now;
        live.current.onRideSpeed(Math.round(along(p.item, p.seconds).metresPerSecond * 3.6));
      }
    };

    const pilot = (now: number, dt: number) => {
      if (!live.current.flying || !flight.current) return;
      const f = (flight.current = fly(flight.current, live.current.flyControls.current, dt));
      const view = map.calculateCameraOptionsFromCameraLngLatAltRotation([f.lon, f.lat], f.altitude, f.heading, f.pitch);
      const center = LngLat.convert(view.center!);
      moveCamera({ lon: center.lng, lat: center.lat, zoom: view.zoom!, pitch: f.pitch, bearing: f.heading }, now);
      if (now - lastPlace > 1000) {
        lastPlace = now;
        place = nearestPlace(map, center.lng, center.lat);
      }
      if (now - lastSpeed > 150) {
        lastSpeed = now;
        live.current.onFlyStatus({ altitude: Math.round(f.altitude / 10) * 10, heading: f.heading, place });
      }
    };

    /** Goes to a camera position, gliding there first if the view just changed. */
    const moveCamera = (target: CameraState, now: number) => {
      const b = blend.current;
      if (b) {
        const f = Math.min(1, (now - b.startedAt) / 1600);
        const far = Math.abs(b.from.lon - target.lon) + Math.abs(b.from.lat - target.lat) > 0.05;
        const from = far ? { ...target, zoom: target.zoom - 2, pitch: Math.min(target.pitch, 45) } : b.from;
        target = mix(from, target, f * f * (3 - 2 * f));
        if (f === 1) blend.current = null;
      }
      map.jumpTo({ center: [target.lon, target.lat], zoom: target.zoom, pitch: target.pitch, bearing: target.bearing });
    };

    const loop = (now: number) => {
      const { markers, ride, flying } = live.current;
      const dt = Math.min(200, now - lastFrame);
      lastFrame = now;
      follow(now, dt);
      pilot(now, dt);
      const models = (markers === '3d' || ride || flying) && map.getZoom() >= MODELS_FROM_ZOOM;
      if (models && !ride && now - lastModels >= (reducedMotion() ? 1000 : 32)) {
        lastModels = now;
        map.triggerRepaint();
      }
      const gliding = busFleet.current.gliding(now) || trainFleet.current.gliding(now);
      const interval = frameInterval(map);
      if (now - lastLabels >= (gliding ? Math.min(100, interval) : interval)) drawLabels(now);
      frame = requestAnimationFrame(loop);
    };
    redraw.current = () => drawLabels(performance.now());
    const onMove = () => {
      if (!live.current.ride && !live.current.flying) redraw.current();
    };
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
    for (const kind of Object.keys(BUS_KINDS) as BusKind[]) {
      for (const theme of THEMES) {
        addColorImages(map, busColor(kind, theme));
        void addPicture(map, busImage(kind, theme), busPictureOf(kind, theme));
      }
    }
  }, [map]);

  const lineKey = lines.map((l) => l.id).join();
  useEffect(() => {
    if (!map) return;
    for (const line of lineById.current.values()) {
      for (const theme of THEMES) {
        addColorImages(map, lineColor(line.color, theme));
        void addPicture(map, trainImage(line.id, theme), trainPictureOf(line, theme));
      }
    }
  }, [map, lineKey]);

  useEffect(() => {
    if (!map) return;
    recolor(map, theme);
    recolorLayers(map, theme);
    redraw.current();
  }, [map, theme]);

  const riding = ride !== null;
  const immersed = riding || flying;
  const firstMarkers = useRef(markers);
  useEffect(() => {
    if (!map) return;
    // Riding and flying always happen in 3D.
    showMarkers(map, immersed ? '3d' : markers);
    if (firstMarkers.current !== markers) {
      firstMarkers.current = markers;
      const tilted = markers === '3d' && map.getZoom() >= MODELS_FROM_ZOOM;
      map.easeTo({ pitch: tilted ? TILT : 0, ...(tilted ? {} : { bearing: 0 }), duration: reducedMotion() ? 0 : 600 });
    }
  }, [map, markers, immersed]);

  // Forget vehicles that have left, so an all-day tab doesn't collect them.
  useEffect(() => {
    const present = new Set([...buses, ...trains].map((v) => v.id));
    for (const id of headings.current.keys()) if (!present.has(id)) headings.current.delete(id);
  }, [buses, trains]);

  const radarUrl = radar?.url ?? null;
  useEffect(() => {
    const picture = live.current.radar;
    if (!map || !picture) return;
    showRadar(map, picture);
  }, [map, radarUrl]);
  useEffect(() => {
    if (!map || !radarOpen) return;
    const { lng, lat } = map.getCenter();
    map.easeTo({
      // A place outside the region has no rain to show.
      center: SERVICE_AREA.contains([lng, lat]) ? [lng, lat] : AREA_CENTER, zoom: Math.min(map.getZoom(), RADAR_ZOOM), pitch: 0, bearing: 0,
      duration: reducedMotion() ? 0 : 1500,
    });
    return () => {
      if (map.style) hideRadar(map);
    };
  }, [map, radarOpen]);

  const firstArea = useRef(area);
  useEffect(() => {
    if (map && area !== firstArea.current) goTo(map, area.id, live.current.markers);
  }, [map, area]);

  // Ride whatever is moving nearest to the middle of the map.
  useEffect(() => {
    if (!map || rideRequest === 0) return;
    const now = performance.now();
    const center = map.getCenter();
    let best: VehicleRef | null = null;
    // About 9 km, or what is on screen: never whisk the user off to another city.
    const bounds = map.getBounds();
    let bestDistance = Math.max(0.08, (bounds.getNorth() - bounds.getSouth()) / 2);
    const check = (kind: VehicleRef['kind'], placed: Placed<Bus | Train>[]) => {
      for (const p of placed) {
        if (along(p.item, p.seconds).metresPerSecond < 1) continue;
        const distance = Math.hypot((p.lon - center.lng) * 0.65, p.lat - center.lat);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = { kind, id: p.item.id };
        }
      }
    };
    check('train', trainFleet.current.at(now));
    check('bus', busFleet.current.at(now));
    if (best) live.current.onRide(best);
    else live.current.onNothingToRide();
  }, [map, rideRequest]);

  // Handing the camera over to a ride or flight, and back.
  useEffect(() => {
    if (!map || !immersed) return;
    map.stop();
    map.setMaxZoom(22);
    map.setMaxPitch(85);
    for (const gesture of GESTURES) map[gesture].disable();
    return () => {
      for (const gesture of GESTURES) map[gesture].enable();
      const { lng, lat } = map.getCenter();
      map.setMaxPitch(FREE_MAX_PITCH);
      map.setMaxZoom(20);
      map.easeTo({ center: [lng, lat], zoom: Math.min(16.5, Math.max(13, map.getZoom())), pitch: TILT, duration: reducedMotion() ? 0 : 1000 });
    };
  }, [map, immersed]);

  useEffect(() => {
    if (!map || !flying) return;
    const from = currentCamera(map);
    flight.current = takeOff(from);
    blend.current = reducedMotion() ? null : { from, startedAt: performance.now() };
    // Dragging the view looks around; a tap still picks a vehicle.
    const surface = map.getCanvasContainer();
    let last: { id: number; x: number; y: number } | null = null;
    const down = (e: PointerEvent) => {
      last ??= { id: e.pointerId, x: e.clientX, y: e.clientY };
    };
    const move = (e: PointerEvent) => {
      if (!last || e.pointerId !== last.id || !flight.current) return;
      flight.current = look(flight.current, e.clientX - last.x, e.clientY - last.y);
      last = { id: e.pointerId, x: e.clientX, y: e.clientY };
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId === last?.id) last = null;
    };
    const { touchAction } = surface.style;
    surface.style.touchAction = 'none';
    surface.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      flight.current = null;
      surface.style.touchAction = touchAction;
      surface.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [map, flying]);

  useEffect(() => {
    if (map && ride) {
      blend.current = reducedMotion() ? null : { from: currentCamera(map), startedAt: performance.now() };
    }
  }, [map, ride, camera]);

  // From the drone, see through towers that would hide the vehicle.
  const seeThrough = riding && camera === 'drone';
  useEffect(() => {
    map?.setPaintProperty(BUILDINGS, 'fill-extrusion-opacity', seeThrough ? 0.45 : 1);
  }, [map, seeThrough, theme]);

  // Street names lie flat on the road and smear when seen from low down.
  const low = riding && (camera === 'cab' || camera === 'behind');
  useEffect(() => {
    map?.setLayoutProperty('street-names', 'visibility', low ? 'none' : 'visible');
  }, [map, low]);

  useEffect(() => {
    if (!ride) return;
    const list: { id: string }[] = ride.kind === 'bus' ? buses : trains;
    if (!list.some((v) => v.id === ride.id)) live.current.onRideEnded();
  }, [ride, buses, trains]);

  // Light up the whole route of the vehicle that is selected or ridden, with its stops.
  const focus = ride ?? selected;
  const focused = focus && (focus.kind === 'bus' ? buses : trains).find((v) => v.id === focus.id);
  const routeColor = !focused ? null
    : 'system' in focused ? busColor(busKind(focused), theme)
    : lineColor(lines.find((l) => l.id === focused.lineId)?.color, theme);
  useEffect(() => {
    if (!map || !trip || !routeColor) return;
    const source = map.getSource<GeoJSONSource>('route');
    source?.setData({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: trip.coordinates },
      properties: { color: routeColor },
    });
    return () => {
      if (map.style) source?.setData(EMPTY);
    };
  }, [map, trip, routeColor]);

  const next = trip && focused ? nextStopIndex(trip.stops, focused, Date.now() / 1000) : -1;
  useEffect(() => {
    if (!map || !trip || !routeColor) return;
    const source = map.getSource<GeoJSONSource>('route-stops');
    source?.setData(points(trip.stops.map((stop, i) => ({ ...stop, i })), ({ i, id, name, lon, lat }) => ({
      lon, lat, properties: { id, name, color: routeColor, next: i === next, past: i < next },
    })));
    return () => {
      if (map.style) source?.setData(EMPTY);
    };
  }, [map, trip, routeColor, next]);

  useEffect(() => {
    if (!map) return;
    map.getSource<GeoJSONSource>('chosen-stop')?.setData(points(stop ? [stop] : [], ({ lon, lat }) => ({ lon, lat, properties: {} })));
    if (!stop || live.current.flying) return;
    const { x, y } = map.project([stop.lon, stop.lat]);
    const { clientWidth: width, clientHeight: height } = map.getContainer();
    const visible = x > (width > 720 ? 330 : 20) && x < width - 20 && y > 130 && y < height - 380;
    if (stop.zoomIn) {
      map.easeTo({
        center: [stop.lon, stop.lat], zoom: Math.max(map.getZoom(), 17), duration: reducedMotion() ? 0 : 1000,
        offset: [width > 720 ? 155 : 0, (130 + height - 380) / 2 - height / 2],
      });
      return;
    }
    if (visible) return;
    // Out of sight or under the card: bring it to the middle of what is left.
    map.panBy([x - (width > 720 ? width / 2 + 155 : width / 2), y - (130 + height - 380) / 2], { duration: reducedMotion() ? 0 : 500 });
  }, [map, stop]);

  useEffect(() => {
    if (!map) return;
    map.getSource<GeoJSONSource>('listed-stops')?.setData(
      points(listed, ({ id, name, lon, lat }) => ({ lon, lat, properties: { id, name } })),
    );
  }, [map, listed]);

  const located = position !== null;
  useEffect(() => {
    if (!map) return;
    map.getSource<GeoJSONSource>('position')?.setData(points(position ? [position] : [], ({ lon, lat }) => ({ lon, lat, properties: {} })));
  }, [map, position]);
  // On opening, whoever is already looking around isn't dragged away.
  const lookedAround = useRef(false);
  useEffect(() => {
    if (!map) return;
    const onMove = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent) lookedAround.current = true;
    };
    map.on('movestart', onMove);
    return () => void map.off('movestart', onMove);
  }, [map]);
  const wentTo = useRef(0);
  useEffect(() => {
    const { position: at, stop, selected, ride, flying, area, radarOpen, cardOpen } = live.current;
    if (!map || !at || wentTo.current === locate.count) return;
    // Go there once; after that the user may look around. Somewhere else in the world there is nothing to see.
    wentTo.current = locate.count;
    if (!SERVICE_AREA.contains([at.lon, at.lat])) return;
    if (locate.opening && (lookedAround.current || stop || selected || ride || flying || radarOpen || area !== firstArea.current)) return;
    const { clientHeight: height, clientWidth: width } = map.getContainer();
    map.flyTo({
      center: [at.lon, at.lat], zoom: 16, duration: locate.opening || reducedMotion() ? 0 : 1500,
      offset: [width > 720 ? 155 : 0, cardOpen ? -height * 0.18 : 0],
    });
  }, [map, located, locate]);

  // Ring the selected vehicle right away, and move it out from under the card.
  useEffect(() => {
    if (!map) return;
    redraw.current();
    const at = selected && !live.current.flying && find(selected, performance.now());
    if (!at) return;
    const below = map.project([at.lon, at.lat]).y - (map.getContainer().clientHeight - 330);
    if (below > 0) map.panBy([0, below], { duration: reducedMotion() ? 0 : 500 });
  }, [map, selected]);

  useEffect(() => {
    const coordinates = live.current.trip?.coordinates;
    if (!map || routeRequest === 0 || !coordinates?.length) return;
    const bounds = new LngLatBounds();
    for (const point of coordinates) bounds.extend(point);
    const wide = window.innerWidth > 720;
    map.fitBounds(bounds, {
      padding: wide ? { left: 350, top: 40, right: 60, bottom: 250 } : { left: 30, top: 130, right: 50, bottom: 300 },
      pitch: 0, bearing: 0, duration: reducedMotion() ? 0 : 1200,
    });
  }, [map, routeRequest]);

  return (
    <>
      <div ref={container} className="map" role="region" aria-label="Map of live vehicles" />
      {failed && <p className="map-error">This browser can't draw the map. It needs WebGL turned on.</p>}
    </>
  );
}

type Point = ReturnType<typeof offset>;
