import { useEffect, useState } from 'react';

/** A choice that is remembered in this browser. */
export function useSaved<T extends string>(key: string, options: Record<T, unknown>, fallback: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(key);
      return saved && Object.hasOwn(options, saved) ? (saved as T) : fallback;
    } catch {
      return fallback;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Private browsing can block storage; the choice then lasts for this visit.
    }
  }, [key, value]);
  return [value, setValue] as const;
}
