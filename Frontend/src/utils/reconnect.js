import { useEffect, useRef } from 'react';

const listeners = new Set();

export const announceReconnected = () => listeners.forEach((fn) => fn());

export function useReconnected(fn) {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    const run = () => latest.current();
    listeners.add(run);
    return () => listeners.delete(run);
  }, []);
}
