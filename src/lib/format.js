// Presentation helpers for photo metadata.

export function formatDate(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d)) return null;
  return d.toLocaleDateString(undefined, {
    year: 'numeric', month: 'short', day: 'numeric',
  });
}

export function formatDateTime(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d)) return null;
  return d.toLocaleString(undefined, {
    year: 'numeric', month: 'short', day: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

export function yearOf(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  return isNaN(d) ? null : d.getFullYear();
}

export function formatFileSize(bytes) {
  if (!bytes && bytes !== 0) return null;
  const units = ['B', 'KB', 'MB', 'GB'];
  let n = bytes, i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(n < 10 && i > 0 ? 1 : 0)} ${units[i]}`;
}

// EXIF exposure time is stored as a fraction of a second.
export function formatShutter(seconds) {
  if (!seconds && seconds !== 0) return null;
  if (seconds >= 1) return `${seconds}s`;
  return `1/${Math.round(1 / seconds)}s`;
}

export function formatAperture(f) {
  if (!f && f !== 0) return null;
  return `ƒ/${(+f).toFixed(1).replace(/\.0$/, '')}`;
}

export function formatFocal(mm) {
  if (!mm && mm !== 0) return null;
  return `${Math.round(mm)}mm`;
}

export function formatExposure(photo) {
  return [
    formatFocal(photo.focalLength),
    formatAperture(photo.aperture),
    formatShutter(photo.shutter),
    photo.iso ? `ISO ${photo.iso}` : null,
  ].filter(Boolean).join(' · ');
}
