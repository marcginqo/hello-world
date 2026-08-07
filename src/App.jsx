import { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import { useTags } from './lib/useTags.js';
import { useRemoved } from './lib/useRemoved.js';
import { yearOf } from './lib/format.js';
import {
  revokeIndex, loadIndexFromDisk, queryPermission, ensurePermission,
} from './lib/scanFolder.js';
import { loadDirHandle, clearDirHandle } from './lib/db.js';
import Sidebar from './components/Sidebar.jsx';
import PhotoGrid from './components/PhotoGrid.jsx';
import Lightbox from './components/Lightbox.jsx';
import ScanControl from './components/ScanControl.jsx';
import Reconnect from './components/Reconnect.jsx';

// Resolve the index URL against Vite's base so it works when the app is
// served from a sub-path (GitHub Pages) as well as from root.
const INDEX_URL = `${import.meta.env.BASE_URL}photos.json`.replace(/\/\//g, '/');

export default function App() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [reconnect, setReconnect] = useState(null); // {name, handle} when a saved folder needs a click
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState({ camera: null, year: null, tag: null, gps: false });
  const [showRemoved, setShowRemoved] = useState(false);
  const [activeIndex, setActiveIndex] = useState(null);

  const { tags, addTag, removeTag, replaceAll } = useTags();
  const { removed, toggleRemoved } = useRemoved();
  const isRemoved = useCallback((id) => removed.has(id), [removed]);

  // Track a folder-scanned index so its object URLs can be revoked on replace.
  const scannedRef = useRef(null);
  const handleScanned = useCallback((index) => {
    if (scannedRef.current) revokeIndex(scannedRef.current);
    scannedRef.current = index;
    setError(null);
    setReconnect(null);
    setData(index);
    setActiveIndex(null);
    setFilters({ camera: null, year: null, tag: null, gps: false });
    setQuery('');
  }, []);

  useEffect(() => {
    let cancelled = false;

    // 1) Inlined index (self-contained single-file build).
    if (typeof window !== 'undefined' && window.__PHOTO_INDEX__) {
      setData(window.__PHOTO_INDEX__);
      return () => { cancelled = true; };
    }

    // 2) A previously-scanned folder we can reconnect to.
    const tryDiskThenFetch = async () => {
      try {
        const saved = await loadDirHandle();
        if (saved?.handle) {
          const perm = await queryPermission(saved.handle, 'readwrite');
          if (perm === 'granted') {
            const index = await loadIndexFromDisk(saved.handle);
            if (index && !cancelled && !scannedRef.current) {
              scannedRef.current = index;
              setData(index);
              return;
            }
          } else if (perm === 'prompt') {
            // Needs a user gesture to re-grant; show the Reconnect screen.
            if (!cancelled) setReconnect({ name: saved.name, handle: saved.handle });
            return;
          } else {
            await clearDirHandle(); // denied → forget it
          }
        }
      } catch {
        /* fall through to the bundled index */
      }

      // 3) Bundled photos.json fallback (CLI output / samples).
      try {
        const r = await fetch(INDEX_URL);
        if (!r.ok) throw new Error(`Could not load ${INDEX_URL} (${r.status})`);
        const json = await r.json();
        if (!cancelled && !scannedRef.current) setData(json);
      } catch (e) {
        if (!cancelled && !scannedRef.current && !reconnect) setError(e.message);
      }
    };

    tryDiskThenFetch();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reconnect to the saved folder (user gesture) and load its library.
  const doReconnect = useCallback(async () => {
    if (!reconnect?.handle) return false;
    const perm = await ensurePermission(reconnect.handle, 'readwrite');
    if (perm !== 'granted') return false;
    const index = await loadIndexFromDisk(reconnect.handle);
    if (!index) return false;
    if (scannedRef.current) revokeIndex(scannedRef.current);
    scannedRef.current = index;
    setReconnect(null);
    setError(null);
    setData(index);
    return true;
  }, [reconnect]);

  const photos = data?.photos ?? [];

  // Combine read-only EXIF keywords with user tags for each photo.
  const tagsFor = useCallback(
    (photo) => [...(photo.keywords || []), ...(tags[photo.id] || [])],
    [tags],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return photos.filter((p) => {
      if (filters.camera && p.camera !== filters.camera) return false;
      if (filters.year && yearOf(p.taken) !== filters.year) return false;
      if (filters.gps && !p.gps) return false;
      const allTags = tagsFor(p);
      if (filters.tag && !allTags.some((t) => t === filters.tag)) return false;
      if (q) {
        const haystack = [
          p.fileName, p.title, p.camera, p.lens, ...allTags,
        ].filter(Boolean).join(' ').toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [photos, query, filters, tagsFor]);

  // Apply the soft-removed filter last: hide removed photos, unless the user is
  // explicitly viewing the "removed" bin (where they can restore them).
  const visible = useMemo(
    () => filtered.filter((p) => (showRemoved ? removed.has(p.id) : !removed.has(p.id))),
    [filtered, showRemoved, removed],
  );

  const removedCount = useMemo(
    () => photos.reduce((n, p) => n + (removed.has(p.id) ? 1 : 0), 0),
    [photos, removed],
  );

  const activePhoto = activeIndex != null ? visible[activeIndex] : null;

  const step = useCallback((delta) => {
    setActiveIndex((i) => {
      if (i == null) return i;
      const next = i + delta;
      if (next < 0 || next >= visible.length) return i;
      return next;
    });
  }, [visible.length]);

  const resetFilters = () => { setFilters({ camera: null, year: null, tag: null, gps: false }); setQuery(''); };

  if (reconnect && !data) {
    return (
      <Reconnect
        name={reconnect.name}
        onReconnect={doReconnect}
        onScanned={handleScanned}
      />
    );
  }

  if (error) {
    return (
      <div className="empty">
        <h1>◨ Photo Index</h1>
        <p className="error">{error}</p>
        <p>Pick a folder to scan its photos here in your browser:</p>
        <ScanControl onScanned={handleScanned} />
        <p className="hint">…or generate an index with the CLI: <code>npm run scan -- --thumbs</code></p>
      </div>
    );
  }

  if (!data) {
    return <div className="empty"><p>Loading photos…</p></div>;
  }

  return (
    <div className="layout">
      <Sidebar
        photos={photos}
        tagsFor={tagsFor}
        filters={filters}
        setFilters={setFilters}
        allUserTags={tags}
        onImportTags={replaceAll}
        onScanned={handleScanned}
        generatedAt={data.generatedAt}
        folderName={data.source === 'folder' ? data.folderName : null}
      />

      <main className="main">
        <header className="toolbar">
          <input
            type="search"
            className="search"
            placeholder="Search by name, title, camera, lens or tag…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
          <div className="result-count">
            {visible.length}{showRemoved ? ' removed' : ` of ${photos.length - removedCount}`}
            {(query || filters.camera || filters.year || filters.tag || filters.gps) && (
              <button className="link" onClick={resetFilters}>clear</button>
            )}
            <button
              className={`toggle-removed${showRemoved ? ' active' : ''}`}
              onClick={() => { setShowRemoved((v) => !v); setActiveIndex(null); }}
              disabled={removedCount === 0 && !showRemoved}
              title={showRemoved ? 'Back to library' : 'Show removed images'}
            >
              {showRemoved ? '← Back to library' : `🗑 Removed (${removedCount})`}
            </button>
          </div>
        </header>

        {visible.length === 0 ? (
          <div className="no-results">
            {showRemoved ? 'No removed images.' : 'No photos match your search.'}
          </div>
        ) : (
          <PhotoGrid
            photos={visible}
            tagsFor={tagsFor}
            isRemoved={isRemoved}
            onToggleRemoved={toggleRemoved}
            onOpen={(i) => setActiveIndex(i)}
          />
        )}
      </main>

      {activePhoto && (
        <Lightbox
          photo={activePhoto}
          index={activeIndex}
          total={visible.length}
          userTags={tags[activePhoto.id] || []}
          exifKeywords={activePhoto.keywords || []}
          onAddTag={(t) => addTag(activePhoto.id, t)}
          onRemoveTag={(t) => removeTag(activePhoto.id, t)}
          onClose={() => setActiveIndex(null)}
          onPrev={() => step(-1)}
          onNext={() => step(1)}
          onSelectTag={(t) => { setFilters((f) => ({ ...f, tag: t })); setActiveIndex(null); }}
        />
      )}
    </div>
  );
}
