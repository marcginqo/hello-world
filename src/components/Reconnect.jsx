import { useState } from 'react';
import ScanControl from './ScanControl.jsx';

// Shown on startup when a previously-scanned folder is remembered but its
// permission needs to be re-granted (a click). Reconnecting reloads the
// library from the folder's photo-index.json without re-scanning.
export default function Reconnect({ name, onReconnect, onScanned }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const reconnect = async () => {
    setError(null);
    setBusy(true);
    try {
      const ok = await onReconnect();
      if (!ok) setError('Could not reconnect — permission was denied.');
    } catch (e) {
      setError(e?.message || 'Could not reconnect.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="empty">
      <h1>◨ Photo Index</h1>
      <p>Welcome back — reconnect your library to view it again:</p>
      <div className="scan">
        <button className="scan-btn" onClick={reconnect} disabled={busy}>
          {busy ? 'Reconnecting…' : `📁 Reconnect “${name}”`}
        </button>
        {error && <p className="error small">{error}</p>}
      </div>
      <p className="hint">…or index a different folder:</p>
      <ScanControl onScanned={onScanned} />
    </div>
  );
}
