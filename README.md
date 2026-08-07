# Photo Index

Scan a folder of photos, extract their metadata into a single JSON file, and
browse, **search**, **tag**, and **view** them in a React app.

The project has two parts:

1. **Scanner** (`scripts/scan.mjs`) — a small Node script that walks a folder of
   images, reads EXIF / GPS / IPTC / XMP metadata with
   [`exifr`](https://github.com/MikeKovarik/exifr), optionally generates
   thumbnails, and writes `public/photos.json`.
2. **React app** (`src/`) — a [Vite](https://vitejs.dev) + React single-page app
   that reads `photos.json` and gives you a searchable, taggable, filterable
   photo gallery with a full-metadata lightbox.

It ships with a handful of generated sample photos so it runs out of the box.

![grid + lightbox](docs/screenshot.png)

## Quick start

```bash
npm install          # installs deps (sharp is optional, for thumbnails)
npm run dev          # start the app at http://localhost:5173
```

That first run uses the bundled sample photos. To index **your own** photos, see
below.

## Scanning a folder from inside the app

The sidebar has a **📂 Choose photo folder** button (under *Library*). Click it,
pick a folder, and the app reads every image's EXIF/GPS metadata **entirely in
your browser** — no server, nothing uploaded.

The scan **saves its results into the folder you pick**:

- `photo-index.json` — the index, written to the root of the folder
- `thumbs/<id>.webp` — one generated thumbnail per photo

Because it writes those files, the picker asks for **read-and-write** access to
the folder. This makes the library **persistent**: next time you open the app it
reloads that folder automatically (you may need to click **Reconnect** once per
session to re-grant access, unless you chose *Allow on every visit*). Re-scanning
the same folder is **incremental** — only new or changed images are processed,
and nothing is indexed twice.

This uses the [File System Access API](https://developer.mozilla.org/docs/Web/API/File_System_API),
so it works in **Chromium-based browsers (Chrome, Edge, Brave, Arc)**. In
Firefox/Safari the button explains that you should use the command-line scanner
below instead.

## Indexing your own photos (command-line)

The app is a static site: the browser can only display images it can fetch over
HTTP, so your photos need to live under `public/`. Two ways to do that:

**Option A — point the scanner at your folder (it copies images in):**

```bash
npm run scan -- --images /path/to/my/photos --thumbs
npm run dev
```

The scanner copies each image into `public/photos/`, writes thumbnails into
`public/thumbs/` (with `--thumbs`), and regenerates `public/photos.json`.

**Option B — put images under `public/photos/` yourself** (copy or symlink),
then just scan in place:

```bash
# e.g.  ln -s /path/to/my/photos public/photos
npm run scan -- --thumbs
```

Rebuild for production with `npm run build` (output in `dist/`), then deploy the
`dist/` folder anywhere static (Netlify, GitHub Pages, S3, …).

### Scanner options

```
node scripts/scan.mjs [options]

  --images <dir>      Folder of images to scan recursively   (default public/photos)
  --out <file>        Output JSON index                      (default public/photos.json)
  --public <dir>      Web root; src paths are relative to it (default public)
  --thumbs            Generate thumbnails (needs optional `sharp`)
  --thumb-size <px>   Max thumbnail edge in pixels           (default 480)
  --no-copy           Don't copy images; assume they already live under public
  --no-geocode        Skip reverse-geocoding GPS into place-name tags
  --force             Re-index every image (ignore the existing photos.json)
  -h, --help          Show help
```

Re-runs are **incremental**: images unchanged since the last scan (same size and
modified time) are kept from the existing `photos.json` and not re-processed, so
nothing is indexed twice. New/changed images are added; deleted ones drop out.

Supported formats: JPEG, PNG, GIF, WebP, TIFF, HEIC/HEIF, AVIF, BMP, DNG.

Thumbnails are optional but recommended for large libraries — they keep the grid
fast. They require the `sharp` package (installed automatically as an optional
dependency); if it isn't available the scanner falls back to full-size images.

## The JSON format

`public/photos.json` looks like this:

```jsonc
{
  "generatedAt": "2026-08-06T23:57:00.000Z",
  "count": 4,
  "photos": [
    {
      "id": "c28a7a1f8ac4",          // stable hash of the file path
      "src": "/photos/city-night.jpg",
      "thumb": "/thumbs/c28a7a1f8ac4.webp",
      "fileName": "city-night.jpg",
      "relPath": "city-night.jpg",
      "width": 1600,
      "height": 1067,
      "orientation": null,
      "fileSize": 19110,
      "modified": "2026-08-06T23:57:13.660Z",
      "taken": "2024-12-20T22:05:33.000Z",
      "camera": "SONY ILCE-7M4",
      "lens": "FE 24mm F1.4 GM",
      "focalLength": 24,
      "aperture": 2.8,
      "shutter": 0.0166,             // seconds (shown as 1/60s)
      "iso": 3200,
      "gps": { "lat": 49.282, "lon": -123.1171 },
      "title": "Downtown after dark",
      "keywords": []                 // IPTC/XMP keywords baked into the file
    }
  ]
}
```

Any consumer can read this file — the React app is just one example.

## Features

- **Search** across file name, title, camera, lens, and all tags.
- **Filter** by year, camera, tag, or "only photos with a location."
- **Lightbox** with full EXIF (camera, lens, exposure, dimensions, size) and a
  GPS link to OpenStreetMap. Arrow keys navigate, `Esc` closes.
- **Tagging** — add/remove your own tags on any photo. Tags are stored in the
  browser (`localStorage`) so they persist and survive re-scans (photo `id`s are
  derived from the file path). Metadata keywords from the file are shown too.
- **Automatic place-name tags** — photos with GPS are reverse-geocoded during
  indexing and tagged with their road / city / country (via OpenStreetMap
  Nominatim). Toggle it with the *Add place-name tags* checkbox; results are
  cached and calls are rate-limited. See the privacy note below.
- **Remove from library (soft delete)** — hover a thumbnail and tick its
  checkbox to hide a photo. It's never deleted from disk. The **🗑 Removed**
  button in the toolbar shows the removed bin, where you can untick to restore.
  Removed state persists per photo `id`.
- **Incremental scanning** — re-scanning the same folder only processes new or
  changed images; unchanged ones are reused, and nothing is indexed twice. The
  in-app scan reuses the folder's `photo-index.json`; the CLI scanner reuses
  `public/photos.json` (pass `--force` to re-index everything).
- **Export / import tags** as JSON from the sidebar, so tags can be backed up or
  moved between machines.

> **Privacy note:** place-name tagging sends photo coordinates to
> `openstreetmap.org`. It's opt-out per scan in the browser (uncheck the box)
> and via `--no-geocode` in the CLI.

## Sharing a single-file build

`npm run build:single` produces `photo-index-app.html` — one self-contained
HTML file with the app, the index, and all images inlined as data URIs. It has
no external dependencies, so you can email it, drop it on any static host, or
open it directly in a browser. (Tags added in this mode live only in that
browser and it always shows the photos that were baked in at build time.)

## Desktop app (planned)

Packaging this as a native macOS `.dmg` (via Electron) to hand to someone is
feasible but not yet built. The researched approach — including the Gatekeeper
and "must build on a Mac" caveats — is written up in
[docs/DESKTOP-APP.md](docs/DESKTOP-APP.md).

## Regenerating the sample photos

The bundled samples are produced by a dev-only helper:

```bash
npm run gen-samples   # writes 4 JPEGs with full EXIF into public/photos
npm run scan -- --thumbs
```

## Project layout

```
scripts/scan.mjs         image metadata scanner  →  public/photos.json
scripts/gen-samples.mjs  dev-only: generate demo JPEGs with EXIF
public/photos.json       generated index (consumed by the app)
public/photos/           images served to the browser
public/thumbs/           generated thumbnails
src/App.jsx              app shell, search + filter logic
src/components/          Sidebar, PhotoGrid, PhotoCard, Lightbox
src/lib/                 formatting helpers + tag persistence hook
```
