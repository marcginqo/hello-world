// Client-side folder scanner with on-disk persistence.
//
// Uses the File System Access API (window.showDirectoryPicker) in READWRITE
// mode. It parses EXIF/GPS/IPTC/XMP in the browser with exifr, optionally
// reverse-geocodes GPS into place-name tags, generates thumbnails, and writes
// the results INTO the picked folder:
//   <folder>/photo-index.json   — the index the app reloads on open
//   <folder>/thumbs/<id>.webp    — one thumbnail per photo
// Re-scanning is incremental: unchanged files are reused from the existing
// photo-index.json, so only new/changed images are processed and nothing is
// indexed twice. Chromium-based browsers only.
import exifr from 'exifr/dist/full.esm.mjs';
import { reverseGeocodeTags } from './geocode.js';

const IMAGE_EXTS = new Set([
  'jpg', 'jpeg', 'png', 'gif', 'webp', 'tif', 'tiff',
  'heic', 'heif', 'avif', 'bmp', 'dng',
]);

const INDEX_FILE = 'photo-index.json';
const THUMBS_DIR = 'thumbs';
const SCHEMA = 'photo-index/1';

export function isSupported() {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
}

export async function pickDirectory() {
  return window.showDirectoryPicker({ id: 'photo-index', mode: 'readwrite' });
}

// Permission helpers for handles restored from IndexedDB.
export async function ensurePermission(handle, mode = 'readwrite') {
  if (!handle?.queryPermission) return 'granted';
  const q = await handle.queryPermission({ mode });
  if (q === 'granted') return 'granted';
  const r = await handle.requestPermission({ mode });
  return r;
}
export async function queryPermission(handle, mode = 'readwrite') {
  if (!handle?.queryPermission) return 'granted';
  return handle.queryPermission({ mode });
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

// Walk the folder for images, skipping our own generated output so the scanner
// never ingests its thumbnails or index file.
async function* walk(dirHandle, prefix = '') {
  for await (const entry of dirHandle.values()) {
    if (prefix === '' && entry.kind === 'directory' && entry.name === THUMBS_DIR) continue;
    if (prefix === '' && entry.kind === 'file' && entry.name === INDEX_FILE) continue;
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.kind === 'directory') {
      yield* walk(entry, rel);
    } else if (IMAGE_EXTS.has(extOf(entry.name))) {
      yield { entry, rel };
    }
  }
}

// --- File System Access helpers --------------------------------------------

// Resolve a possibly-nested folder-relative path to a file handle.
async function resolvePath(dirHandle, relPath, { create = false } = {}) {
  const parts = relPath.split('/').filter(Boolean);
  const fileName = parts.pop();
  let dir = dirHandle;
  for (const part of parts) dir = await dir.getDirectoryHandle(part, { create });
  return dir.getFileHandle(fileName, { create });
}

async function getFileByPath(dirHandle, relPath) {
  const handle = await resolvePath(dirHandle, relPath);
  return handle.getFile();
}

async function writeFile(dirHandle, relPath, data) {
  const handle = await resolvePath(dirHandle, relPath, { create: true });
  const writable = await handle.createWritable();
  await writable.write(data);
  await writable.close();
}

// Downscale to a thumbnail Blob (webp). Honours EXIF orientation. Returns
// {blob:null} if the browser can't decode the image (e.g. HEIC).
async function makeThumb(file, maxEdge) {
  let bmp;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return { blob: null, width: null, height: null };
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
  return { blob, width, height };
}

// Build the persisted (disk) record for a freshly-processed file.
function buildDiskRecord({ rel, file, exif, dims, placeTags }) {
  const id = hashId(rel);
  const taken =
    toISO(exif?.DateTimeOriginal) || toISO(exif?.CreateDate) || toISO(exif?.ModifyDate) || null;
  const lat = round(exif?.latitude);
  const lon = round(exif?.longitude);
  const gps = lat != null && lon != null ? { lat, lon } : null;

  const rawKeywords = exif?.Keywords ?? exif?.subject ?? [];
  const keywords = (Array.isArray(rawKeywords) ? rawKeywords : [rawKeywords])
    .filter((k) => typeof k === 'string' && k.trim())
    .map((k) => k.trim());
  for (const t of placeTags || []) {
    if (!keywords.some((k) => k.toLowerCase() === t.toLowerCase())) keywords.push(t);
  }

  const camera = [exif?.Make, exif?.Model]
    .filter(Boolean).map((s) => String(s).trim()).join(' ')
    .replace(/\b(\w+)\s+\1\b/i, '$1') || null;

  return {
    id,
    src: rel, // folder-relative path (portable)
    thumb: dims.blob ? `${THUMBS_DIR}/${id}.webp` : null,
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

function sortPhotos(photos) {
  photos.sort((a, b) => {
    const ta = a.taken || a.modified || '';
    const tb = b.taken || b.modified || '';
    if (ta !== tb) return tb.localeCompare(ta);
    return a.fileName.localeCompare(b.fileName);
  });
}

// Turn a disk record into a display record by resolving object URLs from the
// folder. Thumb is resolved eagerly; the full-size src is resolved lazily on
// demand (getSrc) to keep the live object-URL count low for big libraries.
async function toDisplayRecord(dirHandle, rec) {
  let thumbUrl = null;
  if (rec.thumb) {
    try { thumbUrl = URL.createObjectURL(await getFileByPath(dirHandle, rec.thumb)); } catch { thumbUrl = null; }
  }
  let srcUrl = null;
  const getSrc = async () => {
    if (srcUrl) return srcUrl;
    srcUrl = URL.createObjectURL(await getFileByPath(dirHandle, rec.relPath));
    return srcUrl;
  };
  return {
    ...rec,
    thumb: thumbUrl,
    src: null,
    getSrc,
    _revoke: () => {
      if (thumbUrl) URL.revokeObjectURL(thumbUrl);
      if (srcUrl) URL.revokeObjectURL(srcUrl);
    },
  };
}

// Read and parse the on-disk index (metadata only). Returns [] if absent.
export async function readDiskIndex(dirHandle) {
  try {
    const file = await getFileByPath(dirHandle, INDEX_FILE);
    const parsed = JSON.parse(await file.text());
    return Array.isArray(parsed?.photos) ? parsed.photos : [];
  } catch {
    return [];
  }
}

/**
 * Load a previously-scanned library from disk into display records.
 * Records whose source file is missing are skipped (not deleted from json).
 * @returns {Promise<object|null>} index or null if there's no photo-index.json
 */
export async function loadIndexFromDisk(dirHandle) {
  const diskPhotos = await readDiskIndex(dirHandle);
  if (diskPhotos.length === 0) {
    // Distinguish "no index file" from "empty index".
    try { await getFileByPath(dirHandle, INDEX_FILE); } catch { return null; }
  }
  const photos = [];
  for (const rec of diskPhotos) {
    try {
      await getFileByPath(dirHandle, rec.relPath); // verify source still exists
      photos.push(await toDisplayRecord(dirHandle, rec));
    } catch {
      /* source deleted since last scan — skip */
    }
  }
  sortPhotos(photos);
  return {
    generatedAt: new Date().toISOString(),
    count: photos.length,
    photos,
    folderName: dirHandle.name,
    source: 'folder',
  };
}

/**
 * Scan a picked directory, writing thumbnails + photo-index.json into it.
 * Incremental against the existing on-disk index.
 */
export async function scanDirectory(dirHandle, {
  onProgress, thumbSize = 480, geocode = false,
} = {}) {
  const existing = await readDiskIndex(dirHandle);
  const existingById = new Map(existing.map((r) => [r.id, r]));

  // Collect handles first so we can report a total.
  const items = [];
  for await (const it of walk(dirHandle)) items.push(it);

  const thumbsDir = await dirHandle.getDirectoryHandle(THUMBS_DIR, { create: true });

  const diskRecords = [];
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
        diskRecords.push(prev); // keep as-is (incl. its thumb + place tags)
        reused++;
      } else {
        let exif = null;
        try {
          exif = await exifr.parse(file, {
            tiff: true, exif: true, gps: true, iptc: true, xmp: true, mergeOutput: true,
          });
        } catch { exif = null; }

        const dims = await makeThumb(file, thumbSize);
        if (dims.blob) {
          const writable = await thumbsDir.getFileHandle(`${id}.webp`, { create: true })
            .then((h) => h.createWritable());
          await writable.write(dims.blob);
          await writable.close();
        }

        let placeTags = [];
        const lat = round(exif?.latitude);
        const lon = round(exif?.longitude);
        if (geocode && lat != null && lon != null) {
          placeTags = await reverseGeocodeTags(lat, lon);
        }

        diskRecords.push(buildDiskRecord({ rel, file, exif, dims, placeTags }));
        added++;
      }
    } catch {
      /* unreadable file — skip */
    }
    done++;
    onProgress?.(done, items.length);
  }

  sortPhotos(diskRecords);

  // Write the index last, so it never references thumbs that weren't written.
  const diskIndex = {
    schema: SCHEMA,
    generatedAt: new Date().toISOString(),
    count: diskRecords.length,
    thumbSize,
    photos: diskRecords,
  };
  await writeFile(dirHandle, INDEX_FILE, JSON.stringify(diskIndex, null, 2));

  // Build display records (resolve URLs from disk) for immediate rendering.
  const photos = [];
  for (const rec of diskRecords) photos.push(await toDisplayRecord(dirHandle, rec));

  return {
    generatedAt: diskIndex.generatedAt,
    count: photos.length,
    photos,
    added,
    reused,
    folderName: dirHandle.name,
    source: 'folder',
  };
}

// Release object URLs from a previous scan/load.
export function revokeIndex(index) {
  if (!index?.photos) return;
  for (const p of index.photos) {
    if (typeof p._revoke === 'function') { p._revoke(); continue; }
    if (p.src?.startsWith?.('blob:')) URL.revokeObjectURL(p.src);
    if (p.thumb?.startsWith?.('blob:')) URL.revokeObjectURL(p.thumb);
  }
}
