import { formatPacificTime } from '../shared/time.ts';
import type { WeatherPlace } from '../shared/types.ts';
import { skyUrl } from './sky.ts';
import { CloseButton } from './VehicleCard.tsx';

const hourText = (time: number) => formatPacificTime(time).replace(':00', '');

/** The current weather near the middle of the map, always in view. */
export function WeatherButton({ place, onOpen }: { place: WeatherPlace; onOpen: () => void }) {
  const warning = place.warnings[0]?.text;
  return (
    <button
      type="button" className="weather-button" onClick={onOpen}
      aria-label={[`Weather in ${place.name}: ${place.temperature}°, ${place.condition}`, warning].filter(Boolean).join('. ')}
    >
      <img src={skyUrl(place.sky)} alt="" />
      <strong>{place.temperature}°</strong>
      {warning && <span className="sign limited" />}
    </button>
  );
}

export function WeatherCard({ place, onRadar, onClose }: { place: WeatherPlace; onRadar: () => void; onClose: () => void }) {
  return (
    <section className="vehicle-card" aria-label="Weather">
      <header>
        <img src={skyUrl(place.sky)} alt="" width="38" height="38" />
        <h1>{place.temperature}° in {place.name}</h1>
        <CloseButton onClose={onClose} />
      </header>
      <p>
        <strong>{place.condition}</strong>
        {place.wind !== null && `, wind ${Math.round(place.wind)} km/h`}
      </p>
      {place.warnings.map(({ text, url }) => (
        <p key={text} className="weather-warning">
          <span className="sign limited" aria-hidden="true" />
          {url ? <a href={url} target="_blank" rel="noreferrer">{text}</a> : text}
        </p>
      ))}
      <ol className="hours" aria-label="Coming hours">
        {place.hours.map((hour) => (
          <li key={hour.time}>
            <time>{hourText(hour.time)}</time>
            <img src={skyUrl(hour.sky)} alt="" />
            <strong>{hour.temperature}°</strong>
            <span aria-label={`${hour.chance}% chance of rain or snow`}>{hour.chance}%</span>
          </li>
        ))}
      </ol>
      <div className="buttons"><button type="button" onClick={onRadar}>Rain radar</button></div>
      <p className="small">
        {place.measured
          ? `Measured at ${place.measured.station}, ${formatPacificTime(place.measured.time)}`
          : 'Forecast for this hour.'}
        {' '}Source: Environment and Climate Change Canada
      </p>
    </section>
  );
}
