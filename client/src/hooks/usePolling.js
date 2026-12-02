import { useEffect, useRef, useState } from 'react';

/**
 * Poll a function on an interval until `stopWhen` says to stop.
 *
 * A render takes minutes, so the client cannot simply await the POST.
 * It queues the job, then watches the job document until it reaches a
 * terminal state. Websockets would be tidier; polling is a few lines and
 * cannot get wedged.
 */
export function usePolling(fn, { intervalMs = 1500, enabled = true, stopWhen } = {}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const savedFn = useRef(fn);
  savedFn.current = fn;

  useEffect(() => {
    if (!enabled) return undefined;

    let cancelled = false;
    let timer;

    const run = async () => {
      try {
        const result = await savedFn.current();
        if (cancelled) return;
        setData(result);
        setError(null);
        if (stopWhen?.(result)) return;
      } catch (err) {
        if (cancelled) return;
        setError(err.message);
      }
      timer = setTimeout(run, intervalMs);
    };

    run();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [enabled, intervalMs, stopWhen]);

  return { data, error, setData };
}
