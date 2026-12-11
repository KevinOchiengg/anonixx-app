"use client";
import { useEffect, useState } from "react";
import { API_URL } from "@/lib/api";

type State = "up" | "down" | "offline" | "back";

const API_ORIGIN = new URL(API_URL).origin;
const HEALTH_URL = `${API_ORIGIN}/health`;
const NET_URL = "https://www.gstatic.com/generate_204";
const BAD_STATUS = new Set([502, 503, 504]);
const CONFIRM_GAP_MS = 4000;
const RETRY_MS = 10000;
const TIMEOUT_MS = 8000;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const COPY = {
  down: { title: "Back in a moment.", body: "Anonixx is catching its breath. Nothing you shared is lost.", hint: "Checking again on its own." },
  offline: { title: "You're offline.", body: "Check your internet connection.", hint: "" },
  back: { title: "We're back.", body: "Everything's running again.", hint: "" },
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

  useEffect(() => {
    const native = window.fetch.bind(window);
    let checking = false;
    let down = false;
    let retry: number | undefined;

    const serverUp = () => reachable(HEALTH_URL, native);
    const netUp = async () => navigator.onLine && (await reachable(NET_URL, native, true));
    const why = async (): Promise<State> => ((await netUp()) ? "down" : "offline");

    const poll = (delay = RETRY_MS) => {
      window.clearTimeout(retry);
      retry = window.setTimeout(async () => {
        if (await serverUp()) {
          down = false;
          setState("back");
        } else {
          setState(await why());
          poll();
        }
      }, delay);
    };

    const confirm = async () => {
      if (checking || down) return;
      checking = true;
      try {
        if (await serverUp()) return;
        await wait(CONFIRM_GAP_MS);
        if (await serverUp()) return;
        down = true;
        setState(await why());
        poll();
      } finally {
        checking = false;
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
    document.addEventListener("visibilitychange", recheck);
    window.addEventListener("online", recheck);
    return () => {
      window.fetch = native;
      window.clearTimeout(retry);
      document.removeEventListener("visibilitychange", recheck);
      window.removeEventListener("online", recheck);
    };
  }, []);

  if (state === "up") return null;
  const back = state === "back";
  const copy = COPY[state];
  return (
    <div className="srv-down" role="alertdialog" aria-live="assertive" aria-labelledby="srv-down-title">
      <div className="srv-card">
        <span className={`srv-pulse${back ? " ok" : ""}`} aria-hidden />
        <h2 id="srv-down-title">{copy.title}</h2>
        <p>{copy.body}</p>
        {back ? (
          <button type="button" className="pill" onClick={() => window.location.reload()}>Continue</button>
        ) : (
          copy.hint ? <small>{copy.hint}</small> : null
        )}
      </div>
    </div>
  );
}
