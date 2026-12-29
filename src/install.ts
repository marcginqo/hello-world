import { useSyncExternalStore } from 'react';

interface InstallPrompt extends Event {
  prompt: () => Promise<unknown>;
}

let offer: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const update = (next: InstallPrompt | null) => {
  offer = next;
  listeners.forEach((listener) => listener());
};

// Browsers make this offer once, often before anything is on screen.
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  update(event as InstallPrompt);
});
window.addEventListener('appinstalled', () => update(null));

/** Puts the app on the home screen, or null if the browser doesn't offer that (any more). */
export function useInstall(): (() => void) | null {
  const current = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => offer,
  );
  return current && (() => {
    void current.prompt();
    update(null);
  });
}

export function storeApp() {
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // The app works without it; it just opens slower.
    });
  }
}
