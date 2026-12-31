"use client";
// Super admin: post a drop to Anonixx's own pages now (videos go to Instagram as Reels). Twin: Frontend PagesSheet.jsx.
import { useEffect, useRef, useState } from "react";
import { Check, Clapperboard, ExternalLink, Facebook, Instagram, Loader2, X as XIcon } from "lucide-react";
import { XLogo } from "./BrandLogos";
import Sheet from "./Sheet";
import { api, ApiError } from "@/lib/api";
import { ago } from "@/lib/activity";

type PageId = "instagram" | "facebook" | "tiktok" | "x";
type Result = { status?: string; url?: string; error?: string; reason?: string; link_to_add?: string };
type Job = { id: string; status: string; error?: string; only: PageId[]; platforms: Partial<Record<PageId, Result>> };
type Status = {
  blocked: string | null;
  media: string;
  preview_url: string | null;
  caption: string;
  instagram_left: number | null;
  pages: { id: PageId; label: string; ready: boolean; last: { at: string; url?: string; unconfirmed?: boolean; link_to_add?: string } | null }[];
  job: Job | null;
};

const ICONS: Record<PageId, React.ReactNode> = {
  instagram: <Instagram aria-hidden />,
  facebook: <Facebook aria-hidden />,
  tiktok: <Clapperboard aria-hidden />,
  x: <XLogo />,
};
const RUNNING = ["queued", "processing"];

export default function PagesSheet({ dropId, onClose }: { dropId: string; onClose: () => void }) {
  const [st, setSt] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const [caption, setCaption] = useState("");
  const [picked, setPicked] = useState<PageId[]>([]);
  const [job, setJob] = useState<Job | null>(null);
  const [sending, setSending] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    api<Status>(`/publisher/drops/${dropId}`)
      .then((s) => {
        setSt(s);
        setCaption(s.caption);
        setPicked(s.pages.filter((p) => p.ready && !p.last && (p.id === "instagram" || p.id === "facebook") && (p.id !== "instagram" || s.instagram_left !== 0)).map((p) => p.id));
        if (s.job) follow(s.job);
      })
      .catch((e) => setError(e instanceof ApiError ? e.message : "Couldn't load. Try again."));
    return () => { if (timer.current) clearTimeout(timer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dropId]);

  function follow(j: Job) {
    setJob(j);
    if (!RUNNING.includes(j.status)) return;
    timer.current = setTimeout(() => {
      api<{ job: Job }>(`/publisher/jobs/${j.id}?t=${Date.now()}`).then((r) => follow(r.job)).catch(() => follow(j));
    }, 4000);
  }

  async function post() {
    setSending(true);
    setError("");
    try {
      const r = await api<{ job: Job }>(`/publisher/drops/${dropId}`, { method: "POST", body: { platforms: picked, caption } });
      follow(r.job);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't post. Try again.");
    } finally {
      setSending(false);
    }
  }

  const toggle = (id: PageId) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const running = !!job && RUNNING.includes(job.status);
  const done = !!job && !running;

  function line(id: PageId) {
    const page = st?.pages.find((p) => p.id === id);
    if (job?.only.includes(id)) {
      const r = job.platforms[id];
      if (running) return <span className="pp-state"><Loader2 className="spin" aria-hidden /> Posting…</span>;
      if (r?.status === "posted") return <span className="pp-state ok"><Check aria-hidden /> Live{r.url ? <a href={r.url} target="_blank" rel="noopener noreferrer">View <ExternalLink aria-hidden /></a> : null}</span>;
      if (r?.status === "skipped") return <span className="pp-state">Skipped</span>;
      if (r?.status === "unconfirmed") return <span className="pp-state">May be live. Check the page</span>;
      return <span className="pp-state bad"><XIcon aria-hidden /> Didn&apos;t post</span>;
    }
    if (!page?.ready) return <span className="pp-state">Not connected</span>;
    if (id === "instagram" && st?.instagram_left === 0) return <span className="pp-state">No posts left today</span>;
    if (page.last?.unconfirmed) return <span className="pp-state">May be live. Check the page</span>;
    if (page.last) return <span className="pp-state ok"><Check aria-hidden /> Posted {ago(page.last.at)}{page.last.url ? <a href={page.last.url} target="_blank" rel="noopener noreferrer">View <ExternalLink aria-hidden /></a> : null}</span>;
    return null;
  }

  const failed = done && job ? job.only.filter((id) => !["posted", "skipped", "unconfirmed"].includes(job.platforms[id]?.status ?? "")) : [];
  const linkToAdd = job ? job.platforms.facebook?.link_to_add : st?.pages.find((p) => p.id === "facebook")?.last?.link_to_add;
  const why = done && job ? failed.map((id) => job.platforms[id]?.error).find(Boolean) || job.error : null;

  return (
    <Sheet title="Post to our pages" onClose={onClose} closeX>
      {!st && !error ? <p className="small muted pp-load"><Loader2 className="spin" aria-hidden /> Loading…</p> : null}
      {st?.blocked ? <div className="pp-note"><b>Can&apos;t post this one</b>{st.blocked}</div> : null}
      {st && !st.blocked ? (
        <div className="pp">
          <div className="pp-preview">
            {st.preview_url ? <img src={st.preview_url} alt="" /> : <span className="pp-noimg">The drop as a video</span>}
            <span className="pp-kind">{st.media === "image" ? "Post" : "Reel"}</span>
          </div>
          <label className="pp-cap">
            <b>Caption</b>
            <textarea value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={2000} rows={4} disabled={running || done} />
          </label>
          <div className="pp-pages" role="group" aria-label="Pages">
            {st.pages.filter((p) => p.ready || p.id === "instagram" || p.id === "facebook").map((p) => {
              const off = !p.ready || (p.id === "instagram" && st.instagram_left === 0) || running || done;
              return (
                <label key={p.id} className={`pp-row${off ? " off" : ""}`}>
                  <span className={`pp-ic pp-${p.id}`}>{ICONS[p.id]}</span>
                  <span className="pp-name">{p.label}{line(p.id)}</span>
                  {!job || !job.only.includes(p.id) ? (
                    <input type="checkbox" checked={picked.includes(p.id)} disabled={off} onChange={() => toggle(p.id)} aria-label={p.label} />
                  ) : null}
                </label>
              );
            })}
          </div>
          {st.instagram_left != null && st.instagram_left <= 10 && !done ? <p className="small muted">{st.instagram_left} Instagram posts left today.</p> : null}
          {why ? <p className="small err" role="alert">{why}</p> : null}
          {linkToAdd && !running ? <p className="small err" role="alert">Check the first comment on Facebook. If the link isn&apos;t there, add it: {linkToAdd}</p> : null}
        </div>
      ) : null}
      {error ? <p className="small err" role="alert">{error}</p> : null}
      {st && !st.blocked ? (
        done ? (
          <div className="pp-actions">
            {failed.length ? <button type="button" className="btn ghost" onClick={() => { setPicked(failed); setJob(null); }}>Try again</button> : null}
            <button type="button" className="btn" onClick={onClose}>Done</button>
          </div>
        ) : (
          <button type="button" className="btn pp-go" onClick={post} disabled={!picked.length || sending || running || !caption.trim() && st.media === "text"}>
            {running ? "Posting…" : sending ? "Sending…" : `Post now${picked.length ? ` to ${picked.length === 1 ? st.pages.find((p) => p.id === picked[0])?.label : `${picked.length} pages`}` : ""}`}
          </button>
        )
      ) : null}
    </Sheet>
  );
}
