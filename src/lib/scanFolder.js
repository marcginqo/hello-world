// Client-side folder scanner.
//
// Uses the File System Access API (window.showDirectoryPicker) to read a
// folder the user picks, parses EXIF/GPS/IPTC/XMP in the browser with exifr,
// optionally reverse-geocodes GPS into place-name tags, and builds the same
// photo-index records the Node scanner produces — entirely client-side, no
// server. Chromium-based browsers only.
//
// Re-scanning the same folder is incremental: records for unchanged files are
// reused from the cache (no re-parse, no re-geocode), so only new/changed
// images are processed and nothing is indexed twice.
import exifr from 'exifr/dist/full.esm.mjs';
import { reverseGeocodeTags } from './geocode.js';

const IMAGE_EXTS = new Set([
  'jpg', 'jpeg', 'png', 'gif', 'webp', 'tif', 'tiff',
  'heic', 'heif', 'avif', 'bmp', 'dng',
]);

export function isSupported() {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
}

export async function pickDirectory() {
  return window.showDirectoryPicker({ id: 'photo-index', mode: 'read' });
}

function extOf(name) {
  const i = name.lastIndexOf('.');
  return i < 0 ? '' : name.slice(i + 1).toLowerCase();
}

// Deterministic id from the relative path so a file keeps the same id across
// re-scans (djb2). Tags/removed-state and dedup all key off this.
function hashId(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16).padStart(8, '0');
}

function toISO(value) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return isNaN(d) ? null : d.toISOString();
}

function round(n, places = 6) {
  if (typeof n !== 'number' || !isFinite(n)) return null;
  const f = 10 ** places;
  return Math.round(n * f) / f;
}

async function* walk(dirHandle, prefix = '') {
  for await (const entry of dirHandle.values()) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.kind === 'directory') {
      yield* walk(entry, rel);
    } else if (IMAGE_EXTS.has(extOf(entry.name))) {
      yield { entry, rel };
    }
  }
}

// Downscale to a thumbnail data URL (kept as a data URL, not a blob URL, so it
// can be cached in IndexedDB and survive reloads). Honours EXIF orientation.
// Returns {thumb:null} if the browser can't decode the image (e.g. HEIC).
async function makeThumb(file, maxEdge) {
  let bmp;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return { thumb: null, width: null, height: null };
  }
  const { width, height } = bmp;
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const tw = Math.max(1, Math.round(width * scale));
  const th = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = tw;
  canvas.height = th;
  canvas.getContext('2d').drawImage(bmp, 0, 0, tw, th);
  bmp.close?.();
  let thumb = null;
  try { thumb = canvas.toDataURL('image/webp', 0.8); } catch { thumb = null; }
  return { thumb, width, height };
}

async function buildRecord({ rel, file, exif, dims, geocode }) {
  const taken =
    toISO(exif?.DateTimeOriginal) || toISO(exif?.CreateDate) || toISO(exif?.ModifyDate) || null;
  const lat = round(exif?.latitude);
  const lon = round(exif?.longitude);
  const gps = lat != null && lon != null ? { lat, lon } : null;

  const rawKeywords = exif?.Keywords ?? exif?.subject ?? [];
  const keywords = (Array.isArray(rawKeywords) ? rawKeywords : [rawKeywords])
    .filter((k) => typeof k === 'string' && k.trim())
    .map((k) => k.trim());

  // Auto place-name tags from GPS.
  if (geocode && gps) {
    const placeTags = await reverseGeocodeTags(gps.lat, gps.lon);
    for (const t of placeTags) {
      if (!keywords.some((k) => k.toLowerCase() === t.toLowerCase())) keywords.push(t);
    }
  }

  const camera = [exif?.Make, exif?.Model]
    .filter(Boolean).map((s) => String(s).trim()).join(' ')
    .replace(/\b(\w+)\s+\1\b/i, '$1') || null;

  return {
    id: hashId(rel),
    src: URL.createObjectURL(file),
    thumb: dims.thumb || null,
    fileName: file.name,
    relPath: rel,
    width: exif?.ExifImageWidth || dims.width || null,
    height: exif?.ExifImageHeight || dims.height || null,
    orientation: exif?.Orientation ?? null,
    fileSize: file.size,
    modified: toISO(file.lastModified),
    taken,
    camera,
    lens: exif?.LensModel || exif?.Lens || null,
    focalLength: exif?.FocalLength ?? null,
    aperture: exif?.FNumber ?? exif?.ApertureValue ?? null,
    shutter: exif?.ExposureTime ?? null,
    iso: exif?.ISO ?? null,
    gps,
    title: exif?.ImageDescription || exif?.title || null,
    keywords,
  };
}

// Strip the session-only object URL before caching; the thumb (data URL) stays.
function toLean(record) {
  const { src, ...lean } = record;
  return lean;
}

function sortPhotos(photos) {
  photos.sort((a, b) => {
    const ta = a.taken || a.modified || '';
    const tb = b.taken || b.modified || '';
    if (ta !== tb) return tb.localeCompare(ta);
    return a.fileName.localeCompare(b.fileName);
  });
}

/**
 * Scan a picked directory handle into photo records, incrementally.
 * @param {FileSystemDirectoryHandle} dirHandle
 * @param {object} opts
 * @param {(done:number,total:number|null)=>void} [opts.onProgress]
 * @param {number} [opts.thumbSize] max thumbnail edge in px
 * @param {boolean} [opts.geocode] reverse-geocode GPS into place tags
 * @param {Array} [opts.existing] cached lean records from a previous scan
 * @returns {Promise<object>} index { generatedAt, count, photos, leanRecords, added, reused, folderName, source }
 */
export async function scanDirectory(dirHandle, {
  onProgress, thumbSize = 480, geocode = false, existing = [],
} = {}) {
  const existingById = new Map(existing.map((r) => [r.id, r]));

  // First pass: collect handles so we can report a total.
  const items = [];
  for await (const it of walk(dirHandle)) items.push(it);

  const photos = [];
  let done = 0;
  let added = 0;
  let reused = 0;

  for (const { entry, rel } of items) {
    try {
      const file = await entry.getFile();
      const id = hashId(rel);
      const prev = existingById.get(id);
      const unchanged = prev
        && prev.fileSize === file.size
        && prev.modified === toISO(file.lastModified);

      if (unchanged) {
        // Reuse cached metadata + thumb; only the full-size URL is per-session.
        photos.push({ ...prev, src: URL.createObjectURL(file) });
        reused++;
      } else {
        let exif = null;
        try {
          exif = await exifr.parse(file, {
            tiff: true, exif: true, gps: true, iptc: true, xmp: true, mergeOutput: true,
          });
        } catch { exif = null; }
        const dims = await makeThumb(file, thumbSize);
        photos.push(await buildRecord({ rel, file, exif, dims, geocode }));
        added++;
      }
    } catch {
      /* unreadable file — skip */
    }
    done++;
    onProgress?.(done, items.length);
  }

  sortPhotos(photos);

  return {
    generatedAt: new Date().toISOString(),
    count: photos.length,
    photos,
    leanRecords: photos.map(toLean),
    added,
    reused,
    folderName: dirHandle.name,
    source: 'folder',
  };
}

// Release full-size object URLs from a previous scan (thumbs are data URLs).
export function revokeIndex(index) {
  if (!index?.photos) return;
  for (const p of index.photos) {
    if (p.src?.startsWith('blob:')) URL.revokeObjectURL(p.src);
  }
}
