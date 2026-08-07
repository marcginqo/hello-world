#!/usr/bin/env node
/**
 * Photo metadata scanner.
 *
 * Walks a directory of images, reads EXIF / GPS / IPTC / XMP metadata, and
 * writes a single photos.json that the React app consumes. Optionally
 * generates thumbnails (if the optional `sharp` dependency is installed).
 *
 * Usage:
 *   node scripts/scan.mjs [--images <dir>] [--out <file>] [--public <dir>]
 *                         [--thumbs] [--thumb-size <px>] [--no-copy]
 *
 * Defaults:
 *   --images      public/photos        folder to scan (recursively)
 *   --out         public/photos.json   where the index is written
 *   --public      public               web root the app serves from
 *   --thumbs      off                  generate thumbnails into <public>/thumbs
 *   --thumb-size  480                   max thumbnail edge in px
 *
 * The `src` written for each photo is a URL path relative to <public>, so the
 * folder you scan should live inside the app's public/ directory (or be
 * symlinked there) for images to load in the browser.
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import exifr from 'exifr';
import { imageSize } from 'image-size';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');

const IMAGE_EXTS = new Set([
  '.jpg', '.jpeg', '.png', '.gif', '.webp', '.tif', '.tiff',
  '.heic', '.heif', '.avif', '.bmp', '.dng',
]);

function parseArgs(argv) {
  const args = {
    images: 'public/photos',
    out: 'public/photos.json',
    public: 'public',
    thumbs: false,
    thumbSize: 480,
    copy: true,
    geocode: true,
    force: false,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case '--images': args.images = argv[++i]; break;
      case '--out': args.out = argv[++i]; break;
      case '--public': args.public = argv[++i]; break;
      case '--thumbs': args.thumbs = true; break;
      case '--no-copy': args.copy = false; break;
      case '--thumb-size': args.thumbSize = parseInt(argv[++i], 10) || 480; break;
      case '--no-geocode': args.geocode = false; break;
      case '--force': args.force = true; break;
      case '--help': case '-h': printHelp(); process.exit(0); break;
      default:
        console.warn(`Unknown argument: ${a}`);
    }
  }
  return args;
}

function printHelp() {
  console.log(`Photo metadata scanner

Usage: node scripts/scan.mjs [options]

Options:
  --images <dir>      Folder of images to scan recursively (default public/photos)
  --out <file>        Output JSON index (default public/photos.json)
  --public <dir>      Web root; src paths are made relative to this (default public)
  --thumbs            Generate thumbnails (requires optional 'sharp' package)
  --thumb-size <px>   Max thumbnail edge in pixels (default 480)
  --no-copy           Do not copy images into public; assume they already live there
  --no-geocode        Skip reverse-geocoding GPS into place-name tags
  --force             Re-index every image (ignore the existing photos.json)
  -h, --help          Show this help

Re-runs are incremental: images unchanged since the last scan (same size and
modified time) are kept from the existing photos.json and not re-processed, so
nothing is indexed twice. New/changed images are added; deleted ones drop out.
`);
}

async function walk(dir) {
  const out = [];
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT') return out;
    throw err;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...await walk(full));
    } else if (IMAGE_EXTS.has(path.extname(entry.name).toLowerCase())) {
      out.push(full);
    }
  }
  return out;
}

// Try to load sharp lazily; return null if unavailable.
async function loadSharp() {
  try {
    const mod = await import('sharp');
    return mod.default;
  } catch {
    return null;
  }
}

function toWebPath(p) {
  return p.split(path.sep).join('/');
}

// Normalise a JS Date-ish EXIF value to an ISO string, or null.
function toISO(value) {
  if (!value) return null;
  if (value instanceof Date && !isNaN(value)) return value.toISOString();
  const d = new Date(value);
  return isNaN(d) ? null : d.toISOString();
}

function round(n, places = 6) {
  if (typeof n !== 'number' || !isFinite(n)) return null;
  const f = 10 ** places;
  return Math.round(n * f) / f;
}

// --- Reverse geocoding (Nominatim) -----------------------------------------
// Cached per run + rate-limited to respect the usage policy (~1 req/sec).
const geoCache = new Map();
let lastGeoAt = 0;

function tagsFromAddress(a) {
  if (!a) return [];
  const city = a.city || a.town || a.village || a.municipality || a.hamlet || a.suburb;
  const road = a.road || a.pedestrian || a.footway || a.path;
  return [...new Set(
    [road, city, a.state, a.country].map((s) => (s == null ? '' : String(s).trim())).filter(Boolean),
  )];
}

async function reverseGeocode(lat, lon) {
  const key = `${lat.toFixed(4)},${lon.toFixed(4)}`;
  if (geoCache.has(key)) return geoCache.get(key);
  const wait = 1100 - (Date.now() - lastGeoAt);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastGeoAt = Date.now();
  let tags = [];
  try {
    const url = 'https://nominatim.openstreetmap.org/reverse'
      + `?format=jsonv2&lat=${lat}&lon=${lon}&zoom=16&addressdetails=1`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'photo-index/1.0 (metadata scanner)', Accept: 'application/json' },
    });
    if (res.ok) tags = tagsFromAddress((await res.json()).address);
  } catch {
    tags = []; // offline / rate-limited → no place tags, non-fatal
  }
  geoCache.set(key, tags);
  return tags;
}

async function readExistingIndex(outFile) {
  try {
    const raw = await fs.readFile(outFile, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed?.photos) ? parsed.photos : [];
  } catch {
    return [];
  }
}

// Build the normalised photo record from raw exifr output + file stats.
function buildRecord({ id, src, thumb, relPath, fileName, stats, exif, dims }) {
  const width = exif?.ExifImageWidth || exif?.ImageWidth || dims?.width || null;
  const height = exif?.ExifImageHeight || exif?.ImageHeight || dims?.height || null;

  const taken =
    toISO(exif?.DateTimeOriginal) ||
    toISO(exif?.CreateDate) ||
    toISO(exif?.ModifyDate) ||
    null;

  const lat = round(exif?.latitude);
  const lon = round(exif?.longitude);

  // Keyword-style tags can come from IPTC (Keywords) or XMP (subject).
  const rawKeywords = exif?.Keywords ?? exif?.subject ?? [];
  const keywords = (Array.isArray(rawKeywords) ? rawKeywords : [rawKeywords])
    .filter((k) => typeof k === 'string' && k.trim())
    .map((k) => k.trim());

  const camera = [exif?.Make, exif?.Model]
    .filter(Boolean)
    .map((s) => String(s).trim())
    .join(' ')
    .replace(/\b(\w+)\s+\1\b/i, '$1') || null; // collapse "Canon Canon"

  return {
    id,
    src,
    thumb: thumb || src,
    fileName,
    relPath: toWebPath(relPath),
    width,
    height,
    orientation: exif?.Orientation ?? null,
    fileSize: stats.size,
    modified: toISO(stats.mtime),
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

async function main() {
  const args = parseArgs(process.argv);

  const imagesDir = path.resolve(projectRoot, args.images);
  const publicDir = path.resolve(projectRoot, args.public);
  const outFile = path.resolve(projectRoot, args.out);

  console.log(`Scanning: ${imagesDir}`);
  const files = await walk(imagesDir);
  if (files.length === 0) {
    console.warn('No images found. Nothing to do.');
  }

  const sharp = args.thumbs ? await loadSharp() : null;
  if (args.thumbs && !sharp) {
    console.warn("--thumbs requested but 'sharp' is not installed; run `npm i sharp`. Falling back to full images.");
  }
  const thumbsDir = path.join(publicDir, 'thumbs');
  if (sharp) await fs.mkdir(thumbsDir, { recursive: true });

  // Incremental: reuse records for files unchanged since the last scan.
  const existing = args.force ? [] : await readExistingIndex(outFile);
  const existingById = new Map(existing.map((r) => [r.id, r]));

  const photos = [];
  let done = 0;
  let added = 0;
  let reused = 0;
  for (const file of files) {
    try {
      const stats = await fs.stat(file);
      const relPath = path.relative(imagesDir, file);
      const id = crypto.createHash('sha1').update(relPath).digest('hex').slice(0, 12);

      const prev = existingById.get(id);
      if (!args.force && prev && prev.fileSize === stats.size && prev.modified === toISO(stats.mtime)) {
        photos.push(prev); // unchanged — keep as-is (incl. any place tags)
        reused++;
        done++;
        if (done % 25 === 0 || done === files.length) process.stdout.write(`\r  processed ${done}/${files.length}`);
        continue;
      }

      const buffer = await fs.readFile(file);

      let exif = null;
      try {
        exif = await exifr.parse(buffer, {
          tiff: true, exif: true, gps: true, iptc: true, xmp: true,
          mergeOutput: true,
        });
      } catch {
        exif = null; // unreadable/absent metadata is fine
      }

      let dims = null;
      try { dims = imageSize(buffer); } catch { /* non-fatal */ }

      const relFromPublic = path.relative(publicDir, file);
      const insidePublic = !relFromPublic.startsWith('..');

      // Where the browser will fetch the image from.
      let src;
      if (insidePublic && args.copy) {
        src = '/' + toWebPath(relFromPublic);
      } else if (args.copy) {
        // Copy the image into public/photos so it is web-servable.
        const dest = path.join(publicDir, 'photos', path.relative(imagesDir, file));
        await fs.mkdir(path.dirname(dest), { recursive: true });
        await fs.copyFile(file, dest);
        src = '/' + toWebPath(path.relative(publicDir, dest));
      } else {
        src = '/' + toWebPath(relFromPublic);
      }

      let thumb = null;
      if (sharp) {
        const thumbName = `${id}.webp`;
        const thumbPath = path.join(thumbsDir, thumbName);
        try {
          await sharp(buffer)
            .rotate() // respect EXIF orientation
            .resize(args.thumbSize, args.thumbSize, { fit: 'inside', withoutEnlargement: true })
            .webp({ quality: 78 })
            .toFile(thumbPath);
          thumb = '/' + toWebPath(path.relative(publicDir, thumbPath));
        } catch (e) {
          console.warn(`  thumbnail failed for ${path.basename(file)}: ${e.message}`);
        }
      }

      const record = buildRecord({
        id,
        src,
        thumb,
        relPath,
        fileName: path.basename(file),
        stats,
        exif,
        dims,
      });

      // Auto place-name tags from GPS.
      if (args.geocode && record.gps) {
        const placeTags = await reverseGeocode(record.gps.lat, record.gps.lon);
        for (const t of placeTags) {
          if (!record.keywords.some((k) => k.toLowerCase() === t.toLowerCase())) record.keywords.push(t);
        }
      }

      photos.push(record);
      added++;
    } catch (err) {
      console.warn(`Skipping ${file}: ${err.message}`);
    }
    done++;
    if (done % 25 === 0 || done === files.length) {
      process.stdout.write(`\r  processed ${done}/${files.length}`);
    }
  }
  if (files.length) process.stdout.write('\n');

  // Sort newest-first by taken date, then filename.
  photos.sort((a, b) => {
    const ta = a.taken || a.modified || '';
    const tb = b.taken || b.modified || '';
    if (ta !== tb) return tb.localeCompare(ta);
    return a.fileName.localeCompare(b.fileName);
  });

  const index = {
    generatedAt: new Date().toISOString(),
    count: photos.length,
    photos,
  };

  await fs.mkdir(path.dirname(outFile), { recursive: true });
  await fs.writeFile(outFile, JSON.stringify(index, null, 2));
  console.log(`Wrote ${photos.length} photo record(s) (${added} new, ${reused} unchanged) to ${path.relative(projectRoot, outFile)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
