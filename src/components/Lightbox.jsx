import { useEffect, useState } from 'react';
import {
  formatDateTime, formatFileSize, formatExposure,
} from '../lib/format.js';

function Row({ label, children }) {
  if (children == null || children === '') return null;
  return (
    <div className="meta-row">
      <span className="meta-label">{label}</span>
      <span className="meta-value">{children}</span>
    </div>
  );
}

export default function Lightbox({
  photo, index, total, userTags, exifKeywords,
  onAddTag, onRemoveTag, onClose, onPrev, onNext, onSelectTag,
}) {
  const [draft, setDraft] = useState('');
  // Full-size src may be a plain path (bundled index) or resolved lazily from
  // disk via getSrc() (folder-scanned library). Fall back to the thumb.
  const [fullSrc, setFullSrc] = useState(photo.src || photo.thumb || null);

  useEffect(() => {
    let cancelled = false;
    setFullSrc(photo.src || photo.thumb || null);
    if (!photo.src && typeof photo.getSrc === 'function') {
      photo.getSrc().then((url) => { if (!cancelled && url) setFullSrc(url); }).catch(() => {});
    }
    return () => { cancelled = true; };
  }, [photo]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') onPrev();
      else if (e.key === 'ArrowRight') onNext();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, onPrev, onNext]);

  const submit = (e) => {
    e.preventDefault();
    onAddTag(draft);
    setDraft('');
  };

  const dims = photo.width && photo.height ? `${photo.width} × ${photo.height}` : null;
  const exposure = formatExposure(photo);

  return (
    <div className="lightbox" onClick={onClose}>
      <div className="lightbox-inner" onClick={(e) => e.stopPropagation()}>
        <div className="stage">
          {index > 0 && (
            <button className="nav prev" onClick={onPrev} aria-label="Previous">‹</button>
          )}
          <img src={fullSrc} alt={photo.title || photo.fileName} />
          {index < total - 1 && (
            <button className="nav next" onClick={onNext} aria-label="Next">›</button>
          )}
        </div>

        <aside className="panel">
          <button className="close" onClick={onClose} aria-label="Close">×</button>
          <h2 className="panel-title">{photo.title || photo.fileName}</h2>
          <p className="panel-sub">{index + 1} of {total}</p>

          <div className="meta">
            <Row label="File">{photo.fileName}</Row>
            <Row label="Taken">{formatDateTime(photo.taken)}</Row>
            <Row label="Camera">{photo.camera}</Row>
            <Row label="Lens">{photo.lens}</Row>
            <Row label="Exposure">{exposure}</Row>
            <Row label="Dimensions">{dims}</Row>
            <Row label="Size">{formatFileSize(photo.fileSize)}</Row>
            {photo.gps && (
              <Row label="Location">
                <a
                  href={`https://www.openstreetmap.org/?mlat=${photo.gps.lat}&mlon=${photo.gps.lon}#map=15/${photo.gps.lat}/${photo.gps.lon}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {photo.gps.lat.toFixed(4)}, {photo.gps.lon.toFixed(4)}
                </a>
              </Row>
            )}
          </div>

          <div className="tag-section">
            <h3>Tags</h3>
            <div className="tag-list">
              {exifKeywords.map((t) => (
                <button
                  key={`k-${t}`}
                  className="chip readonly"
                  title="Keyword from photo metadata"
                  onClick={() => onSelectTag(t)}
                >
                  {t}
                </button>
              ))}
              {userTags.map((t) => (
                <span key={`u-${t}`} className="chip removable">
                  <button className="chip-label" onClick={() => onSelectTag(t)}>{t}</button>
                  <button className="chip-x" onClick={() => onRemoveTag(t)} aria-label={`Remove ${t}`}>×</button>
                </span>
              ))}
              {exifKeywords.length === 0 && userTags.length === 0 && (
                <span className="hint">No tags yet.</span>
              )}
            </div>
            <form className="tag-form" onSubmit={submit}>
              <input
                type="text"
                placeholder="Add a tag…"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
              <button type="submit">Add</button>
            </form>
          </div>
        </aside>
      </div>
    </div>
  );
}
