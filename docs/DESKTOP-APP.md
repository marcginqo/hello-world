# Desktop app (planned / backlog)

Packaging Photo Index as a native macOS app (a `.dmg` you can send to someone)
is feasible but **not yet implemented**. This doc captures the researched
approach so it can be picked up later.

## Two realities to know up front

1. **The `.dmg` must be built on a Mac.** electron-builder shells out to
   `hdiutil` (macOS-only) to make the disk image, and code signing /
   notarization use Apple tooling (`codesign`, `notarytool`) that only runs on
   macOS. A Linux machine can develop and smoke-test the Electron shell but
   cannot produce an openable macOS app.
2. **Gatekeeper.** An unsigned app makes the recipient go to
   *System Settings → Privacy & Security → "Open Anyway"* on first launch (or
   the sender runs `xattr -dr com.apple.quarantine "/Applications/Photo Index.app"`
   before sending). A clean, warning-free double-click requires an Apple
   Developer ID (~$99/yr) plus notarization.

## Recommended tool: Electron (not Tauri)

Tauri on macOS renders in WKWebView (the Safari engine), which does **not**
implement `window.showDirectoryPicker` — that would break the folder scanner.
Electron bundles its own Chromium, so behavior matches the browser build.
Trade-off: larger artifacts (~90–120 MB dmg, ~150–250 MB installed).

## Folder access inside Electron: use the native path

Do **not** rely on `window.showDirectoryPicker` in Electron — there's a known
bug (electron/electron#45225) where the File System Access async iterators
(`dirHandle.values()`, which `src/lib/scanFolder.js` `walk()` uses) hang. Instead:

- **Main process** opens a folder with
  `dialog.showOpenDialog(win, { properties: ['openDirectory'] })`.
- Scan it with Node `fs`, **reusing the existing CLI scanner** — refactor the
  core of `scripts/scan.mjs` into `scripts/scan-core.mjs`
  (`scanToRecords(dir, opts)` returning the records array), shared by both the
  CLI and Electron main.
- Return the index to the renderer over IPC via `contextBridge` (preload).
- The renderer feeds it into the **existing** `handleScanned(index)` in
  `src/App.jsx` — grid, lightbox, filters, and tagging are unchanged because the
  record shape is identical.
- Serve images off disk via a registered `photo://` protocol
  (`src = photo://<abs-path>`) to keep memory flat; `thumb` = a small webp from
  `sharp`.
- Bonus: `sharp` (currently an optional dep) can decode **HEIC** thumbnails the
  browser path never could — promote it to a regular dependency.

## Files this would add / touch

New:
- `electron/main.js` — BrowserWindow; loads `VITE_DEV_SERVER_URL` in dev or
  `dist/index.html` in prod; registers `photo://`; `ipcMain.handle('photo:pickAndScan', …)`.
- `electron/preload.cjs` — CommonJS (avoids the ESM-preload/sandbox interaction,
  since `package.json` is `"type":"module"`); exposes
  `window.photoIndex.pickAndScan()`.
- `scripts/scan-core.mjs` — extracted shared scan logic.
- `build/icon.png` (1024×1024 → electron-builder auto-generates `.icns`).
- `build/entitlements.mac.plist` — JIT entitlements for the hardened runtime /
  notarization.

Touch:
- `src/components/ScanControl.jsx` — if `window.photoIndex` exists (Electron),
  call `window.photoIndex.pickAndScan()`; else keep the browser
  `pickDirectory()/scanDirectory()` path. `isSupported()` also returns `true`
  when `window.photoIndex` is present.
- `src/App.jsx` — optional guard to skip the `file://` `photos.json` fetch in the
  desktop build (harmless today: it falls through to the folder-picker empty
  state).
- `package.json` — add `"main": "electron/main.js"`; devDeps `electron` +
  `electron-builder`; promote `sharp` to a regular dep; scripts below; and an
  electron-builder `build` block (appId `com.marcginqo.photoindex`, productName
  `Photo Index`, mac `dmg` target, category `public.app-category.photography`,
  `hardenedRuntime`, `asarUnpack` for sharp, entitlements). Add
  `"notarize": true` only on the paid path.

Suggested scripts:
```jsonc
"electron:dev": "…vite dev server + electron (concurrently + wait-on)…",
"dist:mac":     "vite build && electron-builder --mac dmg",
"pack:dir":     "vite build && electron-builder --dir"   // unpacked, Linux-testable
```

## Building and sending it (on a Mac)

```bash
# one-time prereqs
#   install Node LTS, then:
xcode-select --install
git clone https://github.com/marcginqo/hello-world.git
cd hello-world && git checkout claude/photo-metadata-indexing-sb6hui
npm install

# build the installer
npm run dist:mac          # → release/Photo Index-<version>.dmg
```

Send the `.dmg`. **Unsigned:** tell the recipient to use *Privacy & Security →
"Open Anyway"* on first launch. **Signed + notarized:** set the env vars, flip
`notarize: true`, then `npm run dist:mac`:
```bash
export CSC_LINK="/path/to/DeveloperID.p12"
export CSC_KEY_PASSWORD="<p12 password>"
export APPLE_ID="<apple id email>"
export APPLE_APP_SPECIFIC_PASSWORD="<app-specific password>"
export APPLE_TEAM_ID="<10-char team id>"
```
For an old Intel Mac recipient, build universal:
`"target": [{ "target": "dmg", "arch": ["universal"] }]`.

## Verification

- **On Linux (pre-handoff):** `npm run build`; `node --check` the new
  main/preload/scan-core; `npm run pack:dir` to build an unpacked Electron app;
  smoke-test under `xvfb-run` (window opens, native folder dialog works, IPC
  returns records, grid/search/lightbox/tagging and `photo://` images all work).
- **On the Mac only:** actual `.dmg` creation, signing/notarization
  (`spctl -a -vv "/Applications/Photo Index.app"`), real Gatekeeper first-launch,
  and darwin `sharp`/HEIC decode.

## Key risks

- ESM `main` vs CommonJS `preload` is the most likely first breakage — keep
  preload as `.cjs`.
- `sharp` is native: must be `asarUnpack`ed, and its darwin binary only installs
  when `npm install` runs on the Mac. HEIC decode further needs the sharp build
  to include libheif (else blank HEIC thumbnails — same graceful fallback as
  today).
- Apple Silicon requires at least ad-hoc signing to launch at all;
  electron-builder does this automatically — don't strip it.
- A transferred `.dmg` carries the quarantine attribute — that's the entire
  free-path Gatekeeper story.

## Zero-work alternative

`npm run build:single` already produces a self-contained `.html` you can email —
no installation, opens in any browser (folder scanner works in Chrome/Edge). A
good stopgap short of a full native app.
