"use client";
import { useEffect, useRef, useState } from "react";
import { WifiOff, X } from "lucide-react";
import { API_URL } from "@/lib/api";
import { announceReconnected } from "@/lib/reconnect";

type State = "up" | "down" | "offline";

const API_ORIGIN = new URL(API_URL).origin;
const HEALTH_URL = `${API_ORIGIN}/health`;
const NET_URL = "https://www.gstatic.com/generate_204";
const BAD_STATUS = new Set([502, 503, 504]);
const CONFIRM_GAP_MS = 4000;
const RETRY_MS = 6000;
const TIMEOUT_MS = 8000;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const COPY = {
  down: { title: "Back in a moment.", body: "Anonixx is catching its breath. Nothing you shared is lost." },
  offline: { title: "You're offline.", body: "Check your internet connection." },
};

async function reachable(url: string, fetcher: typeof fetch, opaque = false): Promise<boolean> {
  try {
    const res = await fetcher(url, { cache: "no-store", mode: opaque ? "no-cors" : "cors", signal: AbortSignal.timeout(TIMEOUT_MS) });
    return opaque || res.ok;
  } catch {
    return false;
  }
}

export default function ServerDown() {
  const [state, setState] = useState<State>("up");
  const [hidden, setHidden] = useState(false);
  const [checking, setChecking] = useState(false);
  const checkNow = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    const native = window.fetch.bind(window);
    let confirming = false;
    let down = false;
    let retry: number | undefined;

    const serverUp = () => reachable(HEALTH_URL, native);
    const netUp = async () => navigator.onLine && (await reachable(NET_URL, native, true));
    const why = async (): Promise<State> => ((await netUp()) ? "down" : "offline");

    const recovered = () => {
      down = false;
      window.clearTimeout(retry);
      setState("up");
      setHidden(false);
      announceReconnected();
    };

    const check = async () => {
      if (await serverUp()) return recovered();
      setState(await why());
      poll();
    };

    const poll = (delay = RETRY_MS) => {
      window.clearTimeout(retry);
      retry = window.setTimeout(check, delay);
    };

    checkNow.current = async () => {
      window.clearTimeout(retry);
      await check();
    };

    const confirm = async () => {
      if (confirming || down) return;
      confirming = true;
      try {
        if (await serverUp()) return;
        await wait(CONFIRM_GAP_MS);
        if (await serverUp()) return;
        down = true;
        setHidden(false);
        setState(await why());
        poll();
      } finally {
        confirming = false;
      }
    };

    window.fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (!url.startsWith(API_ORIGIN)) return native(input, init);
      try {
        const res = await native(input, init);
        if (BAD_STATUS.has(res.status)) void confirm();
        return res;
      } catch (e) {
        if ((e as Error)?.name !== "AbortError") void confirm();
        throw e;
      }
    };

    const recheck = () => { if (down && document.visibilityState === "visible") poll(0); };
    const online = () => { if (down) poll(0); };
    const offline = () => { if (down) setState("offline"); };
    document.addEventListener("visibilitychange", recheck);
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    return () => {
      window.fetch = native;
      window.clearTimeout(retry);
      document.removeEventListener("visibilitychange", recheck);
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
    };
  }, []);

  useEffect(() => {
    if (state === "up" || hidden) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setHidden(true); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state, hidden]);

  if (state === "up" || hidden) return null;
  const offline = state === "offline";
  const copy = COPY[state];

  const retry = async () => {
    setChecking(true);
    try {
      await checkNow.current();
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="srv-down" role="alertdialog" aria-live="assertive" aria-labelledby="srv-down-title">
      <div className="srv-card">
        <button type="button" className="srv-close" aria-label="Close" onClick={() => setHidden(true)}>
          <X size={18} strokeWidth={2} />
        </button>
        {offline ? (
          <span className="srv-icon" aria-hidden><WifiOff size={24} strokeWidth={2} /></span>
        ) : (
          <span className="srv-pulse" aria-hidden />
        )}
        <h2 id="srv-down-title">{copy.title}</h2>
        <p>{copy.body}</p>
        <button type="button" className="pill" onClick={retry} disabled={checking}>
          {checking ? "Checking…" : "Try again"}
        </button>
        <small>Closes by itself once you're back.</small>
      </div>
    </div>
  );
}
