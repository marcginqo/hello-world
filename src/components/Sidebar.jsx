import { useMemo, useRef } from 'react';
import { formatDateTime } from '../lib/format.js';
import ScanControl from './ScanControl.jsx';

// Build a sorted [value, count] list for a facet.
function facetCounts(items, getValue) {
  const map = new Map();
  for (const it of items) {
    const v = getValue(it);
    if (v == null || v === '') continue;
    map.set(v, (map.get(v) || 0) + 1);
  }
  return [...map.entries()];
}

export default function Sidebar({
  photos, tagsFor, filters, setFilters, allUserTags, onImportTags,
  onScanned, generatedAt, folderName,
}) {
  const fileRef = useRef(null);

  const cameras = useMemo(
    () => facetCounts(photos, (p) => p.camera).sort((a, b) => b[1] - a[1]),
    [photos],
  );

  const years = useMemo(
    () => facetCounts(photos, (p) => (p.taken ? new Date(p.taken).getFullYear() : null))
      .sort((a, b) => b[0] - a[0]),
    [photos],
  );

  const tagList = useMemo(() => {
    const map = new Map();
    for (const p of photos) {
      for (const t of tagsFor(p)) map.set(t, (map.get(t) || 0) + 1);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [photos, tagsFor]);

  const set = (key, value) =>
    setFilters((f) => ({ ...f, [key]: f[key] === value ? null : value }));

  const exportTags = () => {
    const blob = new Blob([JSON.stringify(allUserTags, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'photo-index-tags.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const importTags = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        onImportTags(JSON.parse(reader.result));
      } catch {
        alert('Could not read that tags file — expected JSON.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <aside className="sidebar">
      <h1 className="brand">◨ Photo Index</h1>

      <section className="facet">
        <h2>Library</h2>
        <ScanControl onScanned={onScanned} compact />
        {folderName && <p className="hint folder">📁 {folderName}</p>}
      </section>

      <section className="facet">
        <h2>View</h2>
        <label className="check">
          <input
            type="checkbox"
            checked={filters.gps}
            onChange={() => setFilters((f) => ({ ...f, gps: !f.gps }))}
          />
          Only with location
        </label>
      </section>

      {years.length > 0 && (
        <section className="facet">
          <h2>Year</h2>
          <ul className="facet-list">
            {years.map(([year, count]) => (
              <li key={year}>
                <button
                  className={filters.year === year ? 'active' : ''}
                  onClick={() => set('year', year)}
                >
                  <span>{year}</span><span className="count">{count}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {cameras.length > 0 && (
        <section className="facet">
          <h2>Camera</h2>
          <ul className="facet-list">
            {cameras.map(([camera, count]) => (
              <li key={camera}>
                <button
                  className={filters.camera === camera ? 'active' : ''}
                  onClick={() => set('camera', camera)}
                  title={camera}
                >
                  <span className="ellipsis">{camera}</span><span className="count">{count}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="facet">
        <h2>Tags</h2>
        {tagList.length === 0 ? (
          <p className="hint">No tags yet. Open a photo to add some.</p>
        ) : (
          <div className="tag-cloud">
            {tagList.map(([tag, count]) => (
              <button
                key={tag}
                className={`chip ${filters.tag === tag ? 'active' : ''}`}
                onClick={() => set('tag', tag)}
              >
                {tag} <span className="count">{count}</span>
              </button>
            ))}
          </div>
        )}
        <div className="tag-io">
          <button className="link" onClick={exportTags}>Export tags</button>
          <button className="link" onClick={() => fileRef.current?.click()}>Import tags</button>
          <input ref={fileRef} type="file" accept="application/json" hidden onChange={importTags} />
        </div>
      </section>

      {generatedAt && (
        <p className="generated">Index built {formatDateTime(generatedAt)}</p>
      )}
    </aside>
  );
}
