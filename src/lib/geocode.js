// Reverse geocoding: turn GPS coordinates into place-name tags.
//
// Uses OpenStreetMap's Nominatim service (free, no API key). Results are cached
// in localStorage keyed by rounded coordinates, and calls are spaced out to
// respect Nominatim's usage policy (~1 request/second). Any failure degrades
// gracefully to "no tags" so indexing never breaks.
//
// Privacy note: enabling this sends photo coordinates to openstreetmap.org.
// It's opt-out per scan (the "Add place-name tags" checkbox).

const CACHE_KEY = 'photo-index:geocode:v1';
const MIN_INTERVAL_MS = 1100;
let lastCallAt = 0;

function loadCache() {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}'); } catch { return {}; }
}
function saveCache(cache) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); } catch { /* quota */ }
}

// ~11 m precision — collapses photos taken at the same spot into one lookup.
function cacheKey(lat, lon) {
  return `${lat.toFixed(4)},${lon.toFixed(4)}`;
}

// Extract a small, meaningful set of tags from a Nominatim address object.
// Exported for testing.
export function tagsFromAddress(address) {
  if (!address) return [];
  const city = address.city || address.town || address.village
    || address.municipality || address.hamlet || address.suburb;
  const road = address.road || address.pedestrian || address.footway || address.path;
  const ordered = [road, city, address.state, address.country];
  return [...new Set(
    ordered.map((s) => (s == null ? '' : String(s).trim())).filter(Boolean),
  )];
}

/**
 * Reverse-geocode a coordinate into place-name tags. Cached + rate-limited.
 * @param {number} lat
 * @param {number} lon
 * @param {(url:string)=>Promise<any>} [fetchJson] injectable fetcher (testing)
 * @returns {Promise<string[]>}
 */
export async function reverseGeocodeTags(lat, lon, fetchJson = defaultFetchJson) {
  if (typeof lat !== 'number' || typeof lon !== 'number') return [];
  const cache = loadCache();
  const key = cacheKey(lat, lon);
  if (Object.prototype.hasOwnProperty.call(cache, key)) return cache[key];

  const wait = MIN_INTERVAL_MS - (Date.now() - lastCallAt);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCallAt = Date.now();

  let tags = [];
  try {
    const url = 'https://nominatim.openstreetmap.org/reverse'
      + `?format=jsonv2&lat=${lat}&lon=${lon}&zoom=16&addressdetails=1`;
    const data = await fetchJson(url);
    tags = tagsFromAddress(data?.address);
  } catch {
    tags = [];
  }

  cache[key] = tags;
  saveCache(cache);
  return tags;
}

async function defaultFetchJson(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`geocode ${res.status}`);
  return res.json();
}
