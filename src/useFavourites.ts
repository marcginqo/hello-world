import { useState } from 'react';

export interface Favourite {
  id: string;
  name: string;
}

const KEY = 'favourite-stops';
/** As many as the server gives in one go. */
const MOST = 20;

function load(): Favourite[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(saved)
      ? saved.filter((f): f is Favourite => typeof f?.id === 'string' && typeof f?.name === 'string').slice(0, MOST)
      : [];
  } catch {
    return [];
  }
}

/** Stops the user starred, kept in this browser. */
export function useFavourites() {
  const [favourites, setFavourites] = useState(load);
  const toggle = ({ id, name }: Favourite) => {
    const next = favourites.some((f) => f.id === id)
      ? favourites.filter((f) => f.id !== id)
      : [...favourites, { id, name }].slice(-MOST);
    setFavourites(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // Private browsing: they last until the page closes.
    }
  };
  return { favourites, toggle };
}
