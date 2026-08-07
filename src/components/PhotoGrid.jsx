import PhotoCard from './PhotoCard.jsx';

export default function PhotoGrid({ photos, tagsFor, onOpen }) {
  return (
    <div className="grid">
      {photos.map((p, i) => (
        <PhotoCard
          key={p.id}
          photo={p}
          tagCount={tagsFor(p).length}
          onClick={() => onOpen(i)}
        />
      ))}
    </div>
  );
}
