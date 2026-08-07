import { formatDate } from '../lib/format.js';

export default function PhotoCard({ photo, tagCount, removed, onToggleRemoved, onClick }) {
  const date = formatDate(photo.taken);
  return (
    <div className={`card${removed ? ' removed' : ''}`} title={photo.fileName}>
      <label
        className="remove-check"
        title={removed ? 'Restore to library' : 'Remove from library'}
        onClick={(e) => e.stopPropagation()}
      >
        <input
          type="checkbox"
          checked={removed}
          onChange={(e) => onToggleRemoved(photo.id, e.target.checked)}
        />
      </label>

      <button className="card-open" onClick={onClick} title={photo.fileName}>
        <div className="card-media">
          <img
            src={photo.thumb || photo.src}
            alt={photo.title || photo.fileName}
            loading="lazy"
            width={photo.width || undefined}
            height={photo.height || undefined}
          />
          <div className="card-badges">
            {photo.gps && <span className="badge" title="Has location">◍</span>}
            {tagCount > 0 && <span className="badge" title={`${tagCount} tag(s)`}>#{tagCount}</span>}
          </div>
        </div>
        <div className="card-meta">
          <span className="card-name">{photo.title || photo.fileName}</span>
          {date && <span className="card-date">{date}</span>}
        </div>
      </button>
    </div>
  );
}
