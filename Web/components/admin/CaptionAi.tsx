"use client";
// AI captions (super admin): engine settings, and how AI-captioned official drops perform.
// App twin: Frontend/src/screens/admin/AdminCaptionAiScreen.jsx.
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Badge } from "@/components/admin/bits";
import { TONES, words } from "@/lib/captionAi";

type Settings = {
  enabled: boolean; tones: string[]; objective: string; emoji: string; max_length: number;
  options: number; affiliate: boolean; categories: string[]; frames: number;
};
type Meta = { settings: Settings; objectives: string[]; categories: { id: string; label: string }[] };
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
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api<Meta>("/caption-ai/settings").then((m) => { setMeta(m); setS(m.settings); }).catch((e) => setError((e as Error).message));
  }, []);

  async function save() {
    if (!s) return;
    setBusy(true);
    setNote("");
    try {
      const r = await api<{ settings: Settings }>("/caption-ai/settings", { method: "PUT", body: s });
      setS(r.settings);
      setNote("Saved.");
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  if (error) return <p className="err">{error}</p>;
  if (!meta || !s) return <p className="muted">Loading…</p>;
  const put = <K extends keyof Settings>(k: K, v: Settings[K]) => setS({ ...s, [k]: v });
  const flip = (list: string[], v: string, max = 99) => (list.includes(v) ? list.filter((x) => x !== v) : list.length < max ? [...list, v] : list);

  return (
    <div className="adm-card">
      <p className="muted small" style={{ margin: 0 }}>
        In the Post Studio, video posts get a &quot;Write captions&quot; button. The AI watches the clip and drafts options; nothing posts without you.
        Explicit videos get a caption from the bank instead.
      </p>
      <label className="small"><input type="checkbox" checked={s.enabled} onChange={(e) => put("enabled", e.target.checked)} /> AI captions on</label>

      <b>Default tone (up to 3)</b>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {TONES.map((t) => <button key={t} className={`adm-btn${s.tones.includes(t) ? " primary" : ""}`} onClick={() => put("tones", flip(s.tones, t, 3))}>{t}</button>)}
      </div>

      <b>Main objective</b>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {["auto", ...meta.objectives].map((o) => <button key={o} className={`adm-btn${s.objective === o ? " primary" : ""}`} onClick={() => put("objective", o)}>{o}</button>)}
      </div>

      <b>Emoji</b>
      <div style={{ display: "flex", gap: 6 }}>
        {["none", "light", "lots"].map((o) => <button key={o} className={`adm-btn${s.emoji === o ? " primary" : ""}`} onClick={() => put("emoji", o)}>{o}</button>)}
      </div>

      <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
        <label className="small">Options per video <input className="adm-input" type="number" min={3} max={5} value={s.options} onChange={(e) => put("options", Number(e.target.value))} style={{ width: 70 }} /></label>
        <label className="small">Longest caption (characters) <input className="adm-input" type="number" min={60} max={500} value={s.max_length} onChange={(e) => put("max_length", Number(e.target.value))} style={{ width: 90 }} /></label>
        <label className="small">Frames looked at <input className="adm-input" type="number" min={4} max={12} value={s.frames} onChange={(e) => put("frames", Number(e.target.value))} style={{ width: 70 }} /></label>
      </div>

      <label className="small"><input type="checkbox" checked={s.affiliate} onChange={(e) => put("affiliate", e.target.checked)} /> Match affiliate offers (active, non-adult offers on the Ads page)</label>
      {s.affiliate ? (
        <>
          <b>Offer categories it may match <span className="muted small">(none picked = all)</span></b>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {meta.categories.map((c) => <button key={c.id} className={`adm-btn${s.categories.includes(c.id) ? " primary" : ""}`} onClick={() => put("categories", flip(s.categories, c.id))}>{c.label}</button>)}
          </div>
        </>
      ) : null}

      <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
        <button className="adm-btn primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
        {note ? <span className="muted small">{note}</span> : null}
      </div>
    </div>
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
            {r.spend.analyses} videos read for about ${r.spend.usd.toFixed(2)}. A leader shows only when two or more groups each have {""}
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
