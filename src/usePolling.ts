import { useEffect, useState } from 'react';

/** Fetches JSON on an interval, pausing while the tab is hidden. Without a url it does nothing. */
export function usePolling<T>(url: string | null, seconds: number) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!url) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | null = null;

    const run = async () => {
      clearTimeout(timer);
      controller?.abort();
      const current = (controller = new AbortController());
      try {
        const res = await fetch(url, { signal: current.signal });
        if (!res.ok) throw new Error(String(res.status));
        const next = (await res.json()) as T;
        if (current.signal.aborted) return;
        setData(next);
        setFailed(false);
      } catch {
        if (current.signal.aborted) return;
        setFailed(true);
      }
      timer = setTimeout(run, seconds * 1000);
    };
    const onVisibility = () => {
      if (document.hidden) {
        clearTimeout(timer);
        controller?.abort();
      } else void run();
    };

    void run();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      clearTimeout(timer);
      controller?.abort();
    };
  }, [url, seconds]);

  return { data, failed };
}
