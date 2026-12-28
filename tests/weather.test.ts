import { describe, expect, it } from 'vitest';
import { parseWeather, skyOf } from '../server/weather.ts';

const NOW = Date.parse('2026-12-28T22:10Z') / 1000;
const en = <T>(value: T) => ({ en: value });
const hour = (time: string, degrees: number) => ({
  timestamp: time, condition: en('Rain'), iconCode: { value: 12 }, temperature: { value: en(degrees) }, lop: { value: en(80) },
});
const place = (current: object = {}, warnings: object[] = []) => ({
  id: 'bc-1', geometry: { coordinates: [-122, 49] },
  properties: {
    name: en('Langley'),
    currentConditions: {
      timestamp: en('2026-12-28T22:00:00Z'), temperature: { value: en(8.3) }, wind: { speed: { value: en(9) } },
      station: { value: en('Airport') }, ...current,
    },
    hourlyForecastGroup: { hourlyForecasts: [hour('2026-12-28T20:00:00Z', 1), hour('2026-12-28T22:00:00Z', 11), hour('2026-12-28T23:00:00Z', 9)] },
    warnings,
  },
});

describe('weather', () => {
  it('uses the measured temperature, and the forecast sky if nobody observed it', () => {
    expect(parseWeather([place()], NOW)[0]).toMatchObject({
      temperature: 8, wind: 9, sky: 'rain', condition: 'Rain', measured: { station: 'Airport' }, hours: [{ temperature: 9, chance: 80 }],
    });
    expect(parseWeather([place({ condition: en('Clear'), iconCode: { value: 30 } })], NOW)[0]).toMatchObject({ sky: 'moon', condition: 'Clear' });
  });
  it('falls back to the forecast when the measurement is old or missing', () => {
    const old = { timestamp: en('2026-12-28T12:00:00Z'), condition: en('Clear'), iconCode: { value: 30 } };
    expect(parseWeather([place(old)], NOW)[0]).toMatchObject({ temperature: 11, sky: 'rain', measured: null });
    expect(parseWeather([place({ temperature: undefined })], NOW)[0]).toMatchObject({ temperature: 11, measured: null });
  });
  it('shows warnings that still apply', () => {
    const warning = (text: string, expiry: string, url = 'https://weather.gc.ca/x') => ({ description: en(text), expiryTime: en(expiry), url: en(url) });
    const { warnings } = parseWeather([place({}, [
      warning('YELLOW WARNING - COASTAL FLOODING', '2026-12-29T02:00:00Z'),
      warning('YELLOW WARNING - WIND', '2026-12-28T20:00:00Z'),
      warning('RAINFALL WARNING ENDED', '2026-12-29T02:00:00Z'),
    ])], NOW)[0]!;
    expect(warnings).toEqual([{ text: 'Yellow warning: coastal flooding', url: 'https://weather.gc.ca/x' }]);
  });
  it('knows the icon numbers', () => {
    expect([0, 3, 10, 12, 17, 19, 24, 32].map(skyOf)).toEqual(['sun', 'partly', 'cloud', 'rain', 'snow', 'storm', 'fog', 'partly-night']);
  });
});
