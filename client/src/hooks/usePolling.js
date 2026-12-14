import { useEffect, useRef, useState } from 'react';

/**
 * Poll a function on an interval until `stopWhen` says to stop.
 *
 * A render takes minutes, so the client cannot simply await the POST.
 * It queues the job, then watches the job document until it finishes.
 */
export function usePolling(fn, { intervalMs = 1500, stopWhen, shouldRetry } = {}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const callbacks = useRef({ fn, stopWhen, shouldRetry });
  callbacks.current = { fn, stopWhen, shouldRetry };

  useEffect(() => {
    const controller = new AbortController();
    let timer;

    const run = async () => {
      try {
        const result = await callbacks.current.fn(controller.signal);
        if (controller.signal.aborted) return;
        setData(result);
        setError(null);
        if (!callbacks.current.stopWhen?.(result)) timer = setTimeout(run, intervalMs);
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err.message);
        if (callbacks.current.shouldRetry?.(err)) timer = setTimeout(run, Math.max(5000, intervalMs));
      }
    };

    run();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [intervalMs]);

  return { data, error, setData };
}
