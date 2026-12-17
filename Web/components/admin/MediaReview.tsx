"use client";
// Member photos and videos are hidden from guests until checked here (backend api/v1/media_review.py).
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useKept } from "@/lib/pageMemory";
import { AllClear, Badge, Pager, fmtDate } from "./bits";
import AdminMedia from "./AdminMedia";

type Item = {
  id: string; kind: string; media_type: string | null; media_url: string | null; images: string[];
  cover_url: string | null; text: string; name: string; created_at: string | null; review: "pending" | "safe" | "adult";
};
type Page = { items: Item[]; total: number; skip: number; limit: number; pending: number };
const STATUSES = ["pending", "safe", "adult"] as const;
const LIMIT = 24;

export default function MediaReview() {
  const [status, setStatus] = useKept<(typeof STATUSES)[number]>("mstatus", "pending");
  const [skip, setSkip] = useKept("mskip", 0);
  const [data, setData] = useState<Page | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<Page>(`/admin/media-review?status=${status}&skip=${skip}&limit=${LIMIT}`));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [status, skip]);
  useEffect(() => { load(); }, [load]);

  async function decide(it: Item, verdict: "safe" | "adult") {
    setBusy(it.id);
    try {
      await api(`/admin/media-review/${it.id}`, { method: "POST", body: { verdict } });
      setData((d) => (d ? { ...d, items: d.items.filter((x) => x.id !== it.id), total: d.total - 1, pending: d.pending - (status === "pending" ? 1 : 0) } : d));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <p className="muted small">
        Members&apos; photos and videos stay hidden from guests, the app stores and Google until you check them.
        Safe: everyone can see it. Adult: only signed-in, 18+ verified members on the web.
        {data ? <> <b>{data.pending}</b> waiting.</> : null}
      </p>
      <div className="adm-seg-sm">
        {STATUSES.map((s) => <button key={s} type="button" className={status === s ? "on" : ""} onClick={() => { setStatus(s); setSkip(0); }}>{s}</button>)}
      </div>
      {error ? <p className="err">{error}</p> : null}
      {!data ? <p className="muted">Loading…</p> : data.items.length === 0 ? <AllClear text={status === "pending" ? "Every photo and video is checked." : "None yet."} /> : (
        <div className="adm-list adm-grid">
          {data.items.map((it) => (
            <div key={it.id} className="adm-card">
              <div className="adm-chips">
                <Badge>{it.media_type || "photo"}</Badge>
                <Badge>{it.kind}</Badge>
                {it.review !== "pending" ? <Badge tone={it.review === "safe" ? "ok" : "bad"}>{it.review}</Badge> : null}
              </div>
              <AdminMedia media={it} />
              {it.text ? <p className="adm-text">{it.text}</p> : null}
              <div className="adm-foot">
                <span className="muted small">{it.name} · {fmtDate(it.created_at)}</span>
              </div>
              <div className="adm-decide">
                {it.review !== "safe" ? <button className="adm-btn ok" disabled={busy === it.id} onClick={() => decide(it, "safe")}>Safe</button> : null}
                {it.review !== "adult" ? <button className="adm-btn danger" disabled={busy === it.id} onClick={() => decide(it, "adult")}>Adult</button> : null}
              </div>
            </div>
          ))}
        </div>
      )}
      {data ? <Pager skip={data.skip} limit={data.limit} total={data.total} onSkip={setSkip} /> : null}
    </>
  );
}
