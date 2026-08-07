import { useState } from 'react';
import { isSupported, pickDirectory, scanDirectory } from '../lib/scanFolder.js';

// Folder picker + scan trigger. Reads a local folder entirely in the browser
// and hands the resulting index back via onScanned.
export default function ScanControl({ onScanned, compact = false }) {
  const [status, setStatus] = useState(null); // {done,total} while scanning
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const supported = isSupported();

  const run = async () => {
    setError(null);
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
        onProgress: (done, total) => setStatus({ done, total }),
      });
      if (index.count === 0) setError('No images found in that folder.');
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
      {status && (
        <p className="hint">
          Scanned {status.done}{status.total != null ? ` / ${status.total}` : ''} photos…
        </p>
      )}
      {error && <p className="error small">{error}</p>}
      {!busy && !error && !compact && (
        <p className="hint">Reads EXIF from a local folder, in your browser.</p>
      )}
    </div>
  );
}
