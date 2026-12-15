import { useEffect, useRef } from "react";

const EVENT = "anonixx:reconnected";

export const announceReconnected = () => window.dispatchEvent(new Event(EVENT));

export function useReconnected(fn: () => void) {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    const run = () => latest.current();
    window.addEventListener(EVENT, run);
    window.addEventListener("online", run);
    return () => {
      window.removeEventListener(EVENT, run);
      window.removeEventListener("online", run);
    };
  }, []);
}
