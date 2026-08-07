import { useCallback, useEffect, useState } from 'react';

// Soft-removed photos: a set of photo ids hidden from the main grid but never
// physically deleted. Persisted in localStorage, keyed by the same stable id
// used for tags, so removal survives re-scans.
const STORAGE_KEY = 'photo-index:removed:v1';

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

export function useRemoved() {
  const [removed, setRemoved] = useState(load);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...removed]));
    } catch {
      /* quota / private mode */
    }
  }, [removed]);

  const toggleRemoved = useCallback((photoId, value) => {
    setRemoved((prev) => {
      const next = new Set(prev);
      const shouldRemove = value == null ? !next.has(photoId) : value;
      if (shouldRemove) next.add(photoId);
      else next.delete(photoId);
      return next;
    });
  }, []);

  return { removed, toggleRemoved };
}
