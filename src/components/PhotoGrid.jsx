import PhotoCard from './PhotoCard.jsx';

export default function PhotoGrid({ photos, tagsFor, isRemoved, onToggleRemoved, onOpen }) {
  return (
    <div className="grid">
      {photos.map((p, i) => (
        <PhotoCard
          key={p.id}
          photo={p}
          tagCount={tagsFor(p).length}
          removed={isRemoved(p.id)}
          onToggleRemoved={onToggleRemoved}
          onClick={() => onOpen(i)}
        />
      ))}
    </div>
  );
}
