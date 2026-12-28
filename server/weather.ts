import type { Sky, WeatherPlace, WeatherResponse } from '../shared/types.ts';
import { Source } from './source.ts';

const URL =
  'https://api.weather.gc.ca/collections/citypageweather-realtime/items?f=json&limit=40&bbox=-123.4,48.95,-121.4,49.6';
/** A measurement older than this is replaced by the forecast for the hour. */
const FRESH_SECONDS = 2.5 * 3600;
const HOURS_SHOWN = 6;

/** Their point for Vancouver is far south, so downtown would count as West Vancouver. */
const MOVED: Record<string, [number, number]> = { 'bc-74': [-123.12, 49.262] };

interface Text { en?: string }
interface Amount { value?: { en?: number | string } }

interface CityWeather {
  id: string;
  geometry: { coordinates: number[] };
  properties: {
    name: Text;
    currentConditions?: {
      timestamp?: Text;
      condition?: Text;
      iconCode?: { value?: number };
      temperature?: Amount;
      wind?: { speed?: Amount };
      station?: { value?: Text };
    };
    hourlyForecastGroup?: {
      hourlyForecasts?: {
        timestamp: string;
        condition?: Text;
        iconCode?: { value?: number };
        temperature?: Amount;
        lop?: Amount;
        wind?: { speed?: Amount };
      }[];
    };
    warnings?: { description?: Text; expiryTime?: Text; url?: Text }[];
  };
}

/** Environment Canada's icon numbers; 30 to 39 are the night versions of 0 to 9. */
export function skyOf(code: number | undefined): Sky {
  if (code === undefined) return 'cloud';
  if (code <= 1) return 'sun';
  if (code === 30 || code === 31) return 'moon';
  if (code <= 5 || code === 22) return 'partly';
  if (code >= 32 && code <= 35) return 'partly-night';
  if ([9, 19, 39, 46, 47].includes(code)) return 'storm';
  if ([7, 8, 15, 16, 17, 18, 25, 26, 37, 38, 40].includes(code)) return 'snow';
  if ([23, 24, 44, 45].includes(code)) return 'fog';
  if ([6, 11, 12, 13, 14, 27, 28, 36].includes(code)) return 'rain';
  return 'cloud';
}

function number(amount: Amount | undefined): number | null {
  const value = amount?.value?.en;
  const parsed = value === undefined || value === null || value === '' ? NaN : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

const seconds = (time: string | undefined) => (time ? Date.parse(time) / 1000 : 0);

export function parseWeather(features: CityWeather[], now: number): WeatherPlace[] {
  return features.flatMap(({ id, geometry, properties: p }): WeatherPlace[] => {
    const current = p.currentConditions;
    const forecast = (p.hourlyForecastGroup?.hourlyForecasts ?? [])
      .map((hour) => ({ ...hour, time: seconds(hour.timestamp), degrees: number(hour.temperature) }))
      .filter((hour) => hour.time > now - 3600 && hour.degrees !== null);
    const next = forecast[0];

    const measuredAt = seconds(current?.timestamp?.en);
    const measured = now - measuredAt < FRESH_SECONDS ? number(current?.temperature) : null;
    const temperature = measured ?? next?.degrees ?? null;
    if (temperature === null) return [];

    // Many stations have no observer, so they report a temperature but not the sky.
    const seen = measured !== null && current?.iconCode?.value !== undefined && current.condition?.en;
    const [lon, lat] = MOVED[id] ?? (geometry.coordinates as [number, number]);
    return [{
      id, name: p.name.en ?? '', lon, lat, temperature: Math.round(temperature),
      sky: skyOf(seen ? current.iconCode!.value : next?.iconCode?.value),
      condition: (seen || next?.condition?.en) ?? '',
      wind: number(measured !== null ? current?.wind?.speed : next?.wind?.speed),
      measured: measured === null ? null : { station: current?.station?.value?.en ?? '', time: measuredAt },
      hours: forecast.filter((hour) => hour.time > now).slice(0, HOURS_SHOWN).map((hour) => ({
        time: hour.time, temperature: Math.round(hour.degrees!), sky: skyOf(hour.iconCode?.value), chance: number(hour.lop) ?? 0,
      })),
      warnings: (p.warnings ?? []).flatMap((warning) => {
        const text = (warning.description?.en ?? '').toLowerCase().replace(' - ', ': ');
        const expiry = seconds(warning.expiryTime?.en);
        if (!text || /\bended\b/.test(text) || (expiry && expiry < now)) return [];
        const url = warning.url?.en ?? '';
        return [{ text: text[0]!.toUpperCase() + text.slice(1), url: url.startsWith('https://weather.gc.ca/') ? url : null }];
      }),
    }];
  });
}

const source = new Source<{ features: CityWeather[] }>('Weather', {
  url: URL, refreshSeconds: 600, keepSeconds: 3 * 3600, check: (data, now) => parseWeather(data.features, now),
});

export async function readWeather(now: number): Promise<WeatherResponse> {
  const data = await source.read(now);
  return { ok: data !== null, places: data ? parseWeather(data.features, now) : [] };
}
