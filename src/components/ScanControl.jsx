import { useState } from 'react';
import { isSupported, pickDirectory, scanDirectory } from '../lib/scanFolder.js';
import { saveDirHandle } from '../lib/db.js';

// Folder picker + scan trigger. Reads a local folder, writes an index +
// thumbnails into it, and hands the resulting library back via onScanned.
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
      const index = await scanDirectory(handle, {
        geocode,
        onProgress: (done, total) => setStatus({ done, total }),
      });
      await saveDirHandle(handle); // remember for reconnect on next open
      if (index.count === 0) {
        setError('No images found in that folder.');
      } else {
        setNote(`${index.count} photo${index.count === 1 ? '' : 's'} · ${index.added} new, ${index.reused} unchanged`);
      }
      onScanned(index);
    } catch (e) {
      if (e?.name === 'NotAllowedError') setError('Write permission was denied — the app needs it to save the index.');
      else setError(e?.message || 'Scan failed.');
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
      {!compact && !busy && !error && (
        <p className="hint">Saves <code>photo-index.json</code> and a <code>thumbs/</code> folder into the folder you pick, so it reloads next time.</p>
      )}
    </div>
  );
}
