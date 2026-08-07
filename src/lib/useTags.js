import { useCallback, useEffect, useState } from 'react';

// User-applied tags live in localStorage keyed by photo id, so they persist
// across sessions and survive re-scans (ids are derived from the file path).
// The scanner's own EXIF/IPTC keywords stay separate and read-only; the app
// merges both when searching and filtering.
const STORAGE_KEY = 'photo-index:tags:v1';

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function useTags() {
  const [tags, setTags] = useState(load);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(tags));
    } catch {
      /* quota / private mode — tags stay in memory for the session */
    }
  }, [tags]);

  const addTag = useCallback((photoId, tag) => {
    const clean = tag.trim();
    if (!clean) return;
    setTags((prev) => {
      const current = prev[photoId] || [];
      if (current.some((t) => t.toLowerCase() === clean.toLowerCase())) return prev;
      return { ...prev, [photoId]: [...current, clean] };
    });
  }, []);

  const removeTag = useCallback((photoId, tag) => {
    setTags((prev) => {
      const current = prev[photoId] || [];
      const next = current.filter((t) => t !== tag);
      const copy = { ...prev };
      if (next.length) copy[photoId] = next;
      else delete copy[photoId];
      return copy;
    });
  }, []);

  const replaceAll = useCallback((next) => {
    setTags(next && typeof next === 'object' ? next : {});
  }, []);

  return { tags, addTag, removeTag, replaceAll };
}
