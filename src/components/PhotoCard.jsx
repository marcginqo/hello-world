import { formatDate } from '../lib/format.js';

export default function PhotoCard({ photo, tagCount, onClick }) {
  const date = formatDate(photo.taken);
  return (
    <button className="card" onClick={onClick} title={photo.fileName}>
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
  );
}
