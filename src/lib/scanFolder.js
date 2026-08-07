// Client-side folder scanner.
//
// Uses the File System Access API (window.showDirectoryPicker) to read a
// folder the user picks, parses EXIF/GPS/IPTC/XMP in the browser with exifr,
// and builds the same photo-index records the Node scanner produces — entirely
// client-side, no server. Chromium-based browsers only.
//
// Importing the explicit ESM build guarantees a browser-compatible exifr.
import exifr from 'exifr/dist/full.esm.mjs';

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

// Deterministic id from the relative path so localStorage tags stay attached
// across re-scans of the same folder (djb2).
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

// Downscale to a thumbnail blob URL; returns null if the browser can't decode
// the image (e.g. HEIC). Honours EXIF orientation.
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
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/webp', 0.8));
  return { thumb: blob ? URL.createObjectURL(blob) : null, width, height };
}

function buildRecord({ rel, file, exif, dims }) {
  const taken =
    toISO(exif?.DateTimeOriginal) || toISO(exif?.CreateDate) || toISO(exif?.ModifyDate) || null;
  const lat = round(exif?.latitude);
  const lon = round(exif?.longitude);
  const rawKeywords = exif?.Keywords ?? exif?.subject ?? [];
  const keywords = (Array.isArray(rawKeywords) ? rawKeywords : [rawKeywords])
    .filter((k) => typeof k === 'string' && k.trim())
    .map((k) => k.trim());
  const camera = [exif?.Make, exif?.Model]
    .filter(Boolean).map((s) => String(s).trim()).join(' ')
    .replace(/\b(\w+)\s+\1\b/i, '$1') || null;

  return {
    id: hashId(rel),
    src: URL.createObjectURL(file),
    thumb: dims.thumb || URL.createObjectURL(file),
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
    gps: lat != null && lon != null ? { lat, lon } : null,
    title: exif?.ImageDescription || exif?.title || null,
    keywords,
  };
}

/**
 * Scan a picked directory handle into photo records.
 * @param {FileSystemDirectoryHandle} dirHandle
 * @param {(done:number,total:number|null)=>void} onProgress
 * @param {number} thumbSize max thumbnail edge in px
 * @returns {Promise<{generatedAt:string,count:number,photos:object[]}>}
 */
export async function scanDirectory(dirHandle, { onProgress, thumbSize = 480 } = {}) {
  // First pass: collect handles so we can report a total.
  const items = [];
  for await (const it of walk(dirHandle)) items.push(it);

  const photos = [];
  let done = 0;
  for (const { entry, rel } of items) {
    try {
      const file = await entry.getFile();
      let exif = null;
      try {
        exif = await exifr.parse(file, {
          tiff: true, exif: true, gps: true, iptc: true, xmp: true, mergeOutput: true,
        });
      } catch { exif = null; }
      const dims = await makeThumb(file, thumbSize);
      photos.push(buildRecord({ rel, file, exif, dims }));
    } catch {
      /* unreadable file — skip */
    }
    done++;
    onProgress?.(done, items.length);
  }

  photos.sort((a, b) => {
    const ta = a.taken || a.modified || '';
    const tb = b.taken || b.modified || '';
    if (ta !== tb) return tb.localeCompare(ta);
    return a.fileName.localeCompare(b.fileName);
  });

  return {
    generatedAt: new Date().toISOString(),
    count: photos.length,
    photos,
    folderName: dirHandle.name,
    source: 'folder',
  };
}

// Release object URLs from a previous scan to avoid leaking memory.
export function revokeIndex(index) {
  if (!index?.photos) return;
  for (const p of index.photos) {
    if (p.src?.startsWith('blob:')) URL.revokeObjectURL(p.src);
    if (p.thumb?.startsWith('blob:') && p.thumb !== p.src) URL.revokeObjectURL(p.thumb);
  }
}
