"use client";
/* eslint-disable @next/next/no-img-element -- drop covers from R2 */
// AI captions (super admin): the switch and settings, progress, recent results with restore, and performance.
// App twin: Frontend/src/screens/admin/AdminCaptionAiScreen.jsx.
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { askConfirm } from "@/lib/confirm";
import { Badge } from "@/components/admin/bits";
import { STATUS_LABEL, words } from "@/lib/captionAi";

type Settings = { auto: boolean; emoji: string; max_length: number; affiliate: boolean; categories: string[]; daily_limit: number };
type Meta = { settings: Settings; ready: boolean; categories: { id: string; label: string }[] };
type Recent = {
  id: string; status: string; at: string | null; caption: string; original: string | null;
  style: string | null; emotion: string | null; tones: string[]; has_offer: boolean; thumb: string | null;
};
type Status = { on: boolean; ready: boolean; waiting: number; today: number; daily_limit: number; counts: Record<string, number>; recent: Recent[] };
type Row = {
  key: string; posts: number; views: number; likes: number; comments: number; shares: number; saves: number;
  engagement_rate: number | null; completion_rate: number | null; offer_ctr: number | null; offer_taps: number; enough_data: boolean;
};
type Report = {
  days: number; groups: Record<string, { rows: Row[]; leader: string | null }>;
  repeated_openings: { opening: string; count: number }[]; spend: { analyses: number; usd: number }; note: string;
};

const pct = (n: number | null) => (n === null ? "—" : `${n}%`);
const GROUP_LABEL: Record<string, string> = { style: "By caption style", emotion: "By emotion", hook: "By hook", cta: "By call to action" };

export function CaptionAiSettings() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [s, setS] = useState<Settings | null>(null);
  const [st, setSt] = useState<Status | null>(null);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const [m, status] = await Promise.all([api<Meta>("/caption-ai/settings"), api<Status>("/caption-ai/status")]);
      setMeta(m); setS(m.settings); setSt(status); setError("");
    } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function save(patch: Partial<Settings>) {
    setBusy("save");
    setNote("");
    try {
      const r = await api<{ settings: Settings }>("/caption-ai/settings", { method: "PUT", body: patch });
      setS(r.settings);
      setNote("Saved.");
      setSt(await api<Status>("/caption-ai/status"));
    } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  }

  async function toggle() {
    if (!s || !st) return;
    if (!s.auto) {
      const ok = await askConfirm({
        title: "Turn on AI captions?",
        message: `The AI writes the caption on every official photo and video drop, replacing the current one (each original is kept and can be restored). ${st.waiting} drops are waiting; it does up to ${s.daily_limit} a day.`,
        confirmLabel: "Turn on", icon: "info",
      });
      if (!ok) return;
    }
    save({ auto: !s.auto });
  }

  async function act(id: string, path: string) {
    setBusy(id);
    try { await api(path, { method: "POST" }); setSt(await api<Status>("/caption-ai/status")); } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  }

  if (error) return <p className="err">{error}</p>;
  if (!meta || !s || !st) return <p className="muted">Loading…</p>;
  const put = <K extends keyof Settings>(k: K, v: Settings[K]) => setS({ ...s, [k]: v });
  const flip = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const done = st.counts.captioned || 0;

  return (
    <>
      <div className="adm-card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <div>
            <b>AI captions</b> {s.auto ? <Badge tone="ok">on</Badge> : <Badge tone="warn">off</Badge>}
            <p className="muted small" style={{ margin: "4px 0 0" }}>
              After you post, the AI reads each official photo and video drop, picks the tone and writes its caption.
            </p>
          </div>
          <button className={`adm-btn${s.auto ? "" : " primary"}`} disabled={!!busy || !meta.ready} onClick={toggle}>{s.auto ? "Turn off" : "Turn on"}</button>
        </div>
        {!meta.ready ? <p className="err small" style={{ margin: 0 }}>ANTHROPIC_API_KEY isn&apos;t set on the server, so it can&apos;t run.</p> : null}
        <div className="adm-stats">
          <span><b>{st.waiting}</b>waiting</span>
          <span><b>{done}</b>captioned</span>
          <span><b>{st.today}/{st.daily_limit}</b>today</span>
          {st.counts.needs_review ? <span><b>{st.counts.needs_review}</b>to check</span> : null}
          {st.counts.explicit ? <span><b>{st.counts.explicit}</b>explicit, kept</span> : null}
          {st.counts.failed ? <span><b>{st.counts.failed}</b>couldn&apos;t read</span> : null}
        </div>
      </div>

      <div className="adm-card" style={{ marginTop: 12 }}>
        <b>Emoji</b>
        <div style={{ display: "flex", gap: 6 }}>
          {["none", "light", "lots"].map((o) => <button key={o} className={`adm-btn${s.emoji === o ? " primary" : ""}`} onClick={() => put("emoji", o)}>{o}</button>)}
        </div>
        <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
          <label className="small">Longest caption (characters) <input className="adm-input" type="number" min={60} max={500} value={s.max_length} onChange={(e) => put("max_length", Number(e.target.value))} style={{ width: 90 }} /></label>
          <label className="small">Drops per day <input className="adm-input" type="number" min={0} max={2000} value={s.daily_limit} onChange={(e) => put("daily_limit", Number(e.target.value))} style={{ width: 90 }} /></label>
        </div>
        <label className="small"><input type="checkbox" checked={s.affiliate} onChange={(e) => put("affiliate", e.target.checked)} /> Attach a matching affiliate offer when one fits</label>
        {s.affiliate ? (
          <>
            <span className="small muted">Offer categories it may match (none picked = all):</span>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {meta.categories.map((c) => <button key={c.id} className={`adm-btn${s.categories.includes(c.id) ? " primary" : ""}`} onClick={() => put("categories", flip(s.categories, c.id))}>{c.label}</button>)}
            </div>
          </>
        ) : null}
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <button className="adm-btn primary" disabled={!!busy} onClick={() => save({ emoji: s.emoji, max_length: s.max_length, daily_limit: s.daily_limit, affiliate: s.affiliate, categories: s.categories })}>Save</button>
          {note ? <span className="muted small">{note}</span> : null}
        </div>
      </div>

      <h3 style={{ margin: "18px 0 8px" }}>Latest</h3>
      {!st.recent.length ? <p className="muted">Nothing captioned yet.</p> : (
        <div className="adm-list">
          {st.recent.map((r) => (
            <div key={r.id} className="adm-card">
              <div style={{ display: "flex", gap: 12 }}>
                {r.thumb ? <img src={r.thumb} alt="" style={{ width: 54, height: 72, objectFit: "cover", borderRadius: 8, flex: "none" }} /> : null}
                <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
                  <span className="small">
                    <Badge tone={r.status === "captioned" ? "ok" : r.status === "needs_review" || r.status === "failed" ? "bad" : "warn"}>{STATUS_LABEL[r.status] || r.status}</Badge>
                    {r.style ? <span className="muted"> · {words(r.style)}{r.emotion ? `, ${words(r.emotion)}` : ""}{r.tones.length ? ` · ${r.tones.join(", ")}` : ""}{r.has_offer ? " · offer" : ""}</span> : null}
                  </span>
                  <div style={{ whiteSpace: "pre-line" }}>{r.caption || <span className="muted">No caption</span>}</div>
                  {r.status === "captioned" && r.original !== null ? <span className="muted small">Before: {r.original || "no caption"}</span> : null}
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {r.status === "captioned" && r.original !== null ? <button className="adm-btn" disabled={busy === r.id} onClick={() => act(r.id, `/caption-ai/restore/${r.id}`)}>Restore original</button> : null}
                <button className="adm-btn" disabled={busy === r.id} onClick={() => act(r.id, `/caption-ai/redo/${r.id}`)}>Write again</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

export function CaptionAiReport() {
  const [days, setDays] = useState(30);
  const [r, setR] = useState<Report | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    setR(null);
    api<Report>(`/caption-ai/report?days=${days}`).then(setR).catch((e) => setError((e as Error).message));
  }, [days]);

  if (error) return <p className="err">{error}</p>;
  return (
    <>
      <div style={{ display: "flex", gap: 6, margin: "0 0 12px" }}>
        {[7, 30, 90].map((d) => <button key={d} className={`adm-btn${days === d ? " primary" : ""}`} onClick={() => setDays(d)}>{d} days</button>)}
      </div>
      {!r ? <p className="muted">Loading…</p> : (
        <>
          <p className="muted small">
            {r.spend.analyses} drops read for about ${r.spend.usd.toFixed(2)}. A leader shows only when two or more groups each have {""}
            5+ posts and 500+ views. {r.note}
          </p>
          {Object.entries(r.groups).map(([name, g]) => (
            <div key={name} className="adm-card" style={{ marginBottom: 12, overflowX: "auto" }}>
              <b>{GROUP_LABEL[name]} {g.leader ? <Badge tone="ok">best: {words(g.leader)}</Badge> : null}</b>
              {g.rows.length ? (
                <table className="adm-table">
                  <thead><tr><th>{name}</th><th>Posts</th><th>Views</th><th>Engagement</th><th>Watched to end</th><th>Offer taps</th><th>Offer CTR</th></tr></thead>
                  <tbody>
                    {g.rows.map((row) => (
                      <tr key={row.key}>
                        <td>{words(row.key)} {row.enough_data ? null : <span className="muted small">(too early)</span>}</td>
                        <td>{row.posts}</td><td>{row.views.toLocaleString()}</td><td>{pct(row.engagement_rate)}</td>
                        <td>{pct(row.completion_rate)}</td><td>{row.offer_taps}</td><td>{pct(row.offer_ctr)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <p className="muted small" style={{ margin: 0 }}>No AI-captioned posts yet.</p>}
            </div>
          ))}
          <div className="adm-card">
            <b>Openings used 3+ times</b>
            {r.repeated_openings.length ? r.repeated_openings.map((o) => <span key={o.opening} className="small">“{o.opening}…” × {o.count}</span>)
              : <p className="muted small" style={{ margin: 0 }}>Nothing repeating.</p>}
          </div>
        </>
      )}
    </>
  );
}
