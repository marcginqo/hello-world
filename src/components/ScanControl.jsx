import { useState } from 'react';
import { isSupported, pickDirectory, scanDirectory } from '../lib/scanFolder.js';
import { loadFolderCache, saveFolderCache } from '../lib/db.js';

// Folder picker + scan trigger. Reads a local folder entirely in the browser,
// re-uses cached records for unchanged files (incremental), and hands the
// resulting index back via onScanned.
export default function ScanControl({ onScanned, compact = false }) {
  const [status, setStatus] = useState(null); // {done,total} while scanning
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [note, setNote] = useState(null); // result summary
  const [geocode, setGeocode] = useState(true);

  const supported = isSupported();

  const run = async () => {
    setError(null);
    setNote(null);
    let handle;
    try {
      handle = await pickDirectory();
    } catch (e) {
      if (e?.name !== 'AbortError') setError('Could not open the folder picker.');
      return; // user cancelled
    }
    setBusy(true);
    setStatus({ done: 0, total: null });
    try {
      const existing = await loadFolderCache(handle.name);
      const index = await scanDirectory(handle, {
        geocode,
        existing,
        onProgress: (done, total) => setStatus({ done, total }),
      });
      await saveFolderCache(handle.name, index.leanRecords);
      if (index.count === 0) {
        setError('No images found in that folder.');
      } else {
        setNote(`${index.count} photo${index.count === 1 ? '' : 's'} · ${index.added} new, ${index.reused} unchanged`);
      }
      onScanned(index);
    } catch (e) {
      setError(e?.message || 'Scan failed.');
    } finally {
      setBusy(false);
      setStatus(null);
    }
  };

  if (!supported) {
    return (
      <div className={compact ? 'scan compact' : 'scan'}>
        <p className="hint">
          Folder scanning needs a Chromium browser (Chrome or Edge). In other
          browsers, use the command-line scanner — see the README.
        </p>
      </div>
    );
  }

  return (
    <div className={compact ? 'scan compact' : 'scan'}>
      <button className="scan-btn" onClick={run} disabled={busy}>
        {busy ? 'Scanning…' : '📂 Choose photo folder'}
      </button>
      <label className="check small" title="Sends photo GPS to openstreetmap.org to name places">
        <input
          type="checkbox"
          checked={geocode}
          onChange={(e) => setGeocode(e.target.checked)}
          disabled={busy}
        />
        Add place-name tags
      </label>
      {status && (
        <p className="hint">
          Scanned {status.done}{status.total != null ? ` / ${status.total}` : ''} photos…
        </p>
      )}
      {note && !busy && <p className="hint">{note}</p>}
      {error && <p className="error small">{error}</p>}
    </div>
  );
}
