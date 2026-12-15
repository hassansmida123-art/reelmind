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
  // { message, status, final }. `final` means polling has given up (a 4xx);
  // otherwise the next attempt is already scheduled.
  const [error, setError] = useState(null);
  // Callers pass fresh closures on every render. Keeping both in refs means
  // a re-render never restarts the loop: when `stopWhen` was an effect
  // dependency, every response re-ran the effect and fired the next request
  // immediately, with no interval and no end.
  const savedFn = useRef(fn);
  savedFn.current = fn;
  const savedStopWhen = useRef(stopWhen);
  savedStopWhen.current = stopWhen;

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
        if (savedStopWhen.current?.(result)) return;
      } catch (err) {
        if (cancelled) return;
        // 4xx will not fix itself (not found, not yours, signed out):
        // asking again every interval only loads the server. Anything
        // else (network down, 5xx, a garbled reply) is retried.
        const final = err.status >= 400 && err.status < 500;
        setError({ message: err.message, status: err.status ?? 0, final });
        if (final) return;
      }
      timer = setTimeout(run, intervalMs);
    };

    run();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [enabled, intervalMs]);

  return { data, error, setData };
}
