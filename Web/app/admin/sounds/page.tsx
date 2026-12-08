"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { Badge } from "@/components/admin/bits";
import { usePaged } from "@/components/admin/bits";
import { askConfirm } from "@/lib/confirm";

type Sound = { id: string; title: string; moods: string[]; energy: string; url: string; active: boolean };
type Tags = { moods: string[]; energy: string };
type Draft = Tags & { file: File; title: string; state: "ready" | "sending" | "done" | "error"; error?: string };

const MOODS = ["sensual", "romantic", "longing", "heartbreak", "regret", "playful", "dark", "calm", "hopeful", "confident"];
const ENERGIES = ["calm", "medium", "intense"];
const MAX_MOODS = 3;

const MAX_MB = 5;
const titleOf = (name: string) => name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();

export default function AdminSounds() {
  const [sounds, setSounds] = useState<Sound[] | null>(null);
  const pg = usePaged(sounds || [], { size: 12, text: (s) => s.title });
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [edit, setEdit] = useState<Tags & { title: string }>({ title: "", moods: [], energy: "medium" });
  const [rematch, setRematch] = useState("");
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const playing = useRef<HTMLAudioElement | null>(null);

  const load = useCallback(async () => {
    try {
      setSounds((await api<{ sounds: Sound[] }>("/sounds/admin")).sounds);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => () => playing.current?.pause(), []);

  function addFiles(list: FileList | null) {
    if (!list) return;
    const next: Draft[] = [];
    for (const f of Array.from(list)) {
      const ok = /\.(mp3|m4a)$/i.test(f.name) || /^audio\/(mpeg|mp3|mp4|m4a|x-m4a)$/.test(f.type);
      if (!ok) { setError(`${f.name}: only mp3 or m4a.`); continue; }
      if (f.size > MAX_MB * 1024 * 1024) { setError(`${f.name} is over ${MAX_MB}MB.`); continue; }
      next.push({ file: f, title: titleOf(f.name), moods: [], energy: "medium", state: "ready" });
    }
    setDrafts((d) => [...d, ...next]);
  }

  const patch = (i: number, p: Partial<Draft>) => setDrafts((d) => d.map((x, j) => (j === i ? { ...x, ...p } : x)));

  async function sendAll() {
    for (let i = 0; i < drafts.length; i++) {
      const d = drafts[i];
      if (d.state === "done" || !d.title.trim() || !d.moods.length) continue;
      patch(i, { state: "sending", error: undefined });
      const form = new FormData();
      form.append("file", d.file, d.file.name);
      form.append("title", d.title.trim());
      form.append("moods", d.moods.join(","));
      form.append("energy", d.energy);
      try {
        await api("/sounds/admin", { method: "POST", body: form });
        patch(i, { state: "done" });
      } catch (e) {
        patch(i, { state: "error", error: (e as Error).message });
      }
    }
    await load();
    setDrafts((d) => d.filter((x) => x.state !== "done"));
  }

  async function act(id: string, fn: () => Promise<unknown>) {
    setBusy(id);
    try { await fn(); await load(); setError(""); } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  }

  function preview(url: string) {
    playing.current?.pause();
    const a = new Audio(url);
    a.volume = 0.6;
    playing.current = a;
    a.play().catch(() => setError("Could not play that file."));
  }

  async function rematchAll() {
    setRematch("busy");
    try {
      const r = await api<{ queued: number }>("/sounds/admin/rematch", { method: "POST" });
      setRematch(`Re-matching ${r.queued} text drops in the background.`);
    } catch (e) { setRematch(""); setError((e as Error).message); }
  }

  const pending = drafts.filter((d) => d.state !== "done");

  return (
    <>
      <h2>Ambient sounds</h2>
      <p className="muted small">
        Each drop gets the track whose moods fit its words. Tag every sound with up to {MAX_MOODS} moods and an energy.
        mp3 or m4a, up to {MAX_MB}MB, only tracks you own.
      </p>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
        <button className="adm-btn" disabled={rematch === "busy"} onClick={rematchAll}>Re-match text drops</button>
        <span className="muted small">{rematch && rematch !== "busy" ? rematch : "Run after adding or re-tagging sounds."}</span>
      </div>
      {error ? <p className="err">{error}</p> : null}

      <div
        className="adm-card"
        style={{ borderStyle: "dashed", alignItems: "center", textAlign: "center", padding: 24, cursor: "pointer", borderColor: over ? "var(--rose)" : undefined }}
        onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); addFiles(e.dataTransfer.files); }}
      >
        <b>Drop sound files here</b>
        <span className="muted small">or tap to choose several at once</span>
        <input ref={input} type="file" accept=".mp3,.m4a,audio/mpeg,audio/mp4" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
      </div>

      {pending.length ? (
        <div className="adm-list">
          {drafts.map((d, i) => d.state === "done" ? null : (
            <div key={i} className="adm-card">
              <div className="adm-search" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <input value={d.title} maxLength={80} onChange={(e) => patch(i, { title: e.target.value })} placeholder="Title" disabled={d.state === "sending"} />
              </div>
              <TagPicker value={d} onChange={(t) => patch(i, t)} />
              <div className="adm-foot">
                <span className="muted small">{d.file.name} · {(d.file.size / 1048576).toFixed(1)}MB{d.state === "sending" ? " · uploading…" : ""}{d.state === "error" ? ` · ${d.error}` : ""}</span>
                <button className="adm-btn" disabled={d.state === "sending"} onClick={() => setDrafts((x) => x.filter((_, j) => j !== i))}>Remove</button>
              </div>
            </div>
          ))}
          <div>
            <button className="adm-btn primary" disabled={drafts.some((d) => d.state === "sending") || pending.some((d) => !d.title.trim() || !d.moods.length)} onClick={sendAll}>
              Upload {pending.length} {pending.length === 1 ? "sound" : "sounds"}
            </button>
          </div>
        </div>
      ) : null}

      <h3 style={{ marginTop: 22 }}>Library</h3>
      {!sounds ? <p className="muted">Loading…</p> : sounds.length === 0 ? <p className="muted">No sounds yet. Confessions stay silent until you add some.</p> : (
        <><div className="adm-list">
          {pg.rows.map((s) => (
            <div key={s.id} className="adm-card" style={s.active ? undefined : { opacity: 0.6 }}>
              {editing === s.id ? (
                <div className="adm-search" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <input value={edit.title} maxLength={80} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
                  <TagPicker value={edit} onChange={(t) => setEdit({ ...edit, ...t })} />
                </div>
              ) : (
                <div className="adm-chips">
                  <b>{s.title}</b>{s.active ? null : <Badge tone="warn">off</Badge>}
                  {s.moods.length ? s.moods.map((m) => <Badge key={m}>{m}</Badge>) : <Badge tone="warn">no moods</Badge>}
                  <span className="muted small">{s.energy}</span>
                </div>
              )}
              <div className="adm-actions" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button className="adm-btn" onClick={() => preview(s.url)}>▶ Play</button>
                {editing === s.id ? (
                  <>
                    <button className="adm-btn primary" disabled={busy === s.id || !edit.title.trim() || !edit.moods.length} onClick={() => act(s.id, async () => { await api(`/sounds/admin/${s.id}`, { method: "PATCH", body: edit }); setEditing(null); })}>Save</button>
                    <button className="adm-btn" onClick={() => setEditing(null)}>Cancel</button>
                  </>
                ) : (
                  <>
                    <button className="adm-btn" onClick={() => { setEditing(s.id); setEdit({ title: s.title, moods: s.moods, energy: s.energy }); }}>Edit</button>
                    <button className="adm-btn" disabled={busy === s.id} onClick={() => act(s.id, () => api(`/sounds/admin/${s.id}`, { method: "PATCH", body: { active: !s.active } }))}>{s.active ? "Turn off" : "Turn on"}</button>
                    <button className="adm-btn danger" disabled={busy === s.id} onClick={async () => { if (await askConfirm({ title: `Delete "${s.title}"?`, message: "This removes the file.", confirmLabel: "Delete", tone: "danger", icon: "delete" })) act(s.id, () => api(`/sounds/admin/${s.id}`, { method: "DELETE" })); }}>Delete</button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>{pg.tools}</>
      )}
    </>
  );
}

function TagPicker({ value, onChange }: { value: Tags; onChange: (t: Tags) => void }) {
  const toggle = (m: string) => {
    const on = value.moods.includes(m);
    if (!on && value.moods.length >= MAX_MOODS) return;
    onChange({ ...value, moods: on ? value.moods.filter((x) => x !== m) : [...value.moods, m] });
  };
  return (
    <div style={{ display: "grid", gap: 8, width: "100%" }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }} aria-label="Moods">
        {MOODS.map((m) => (
          <button key={m} type="button" className={`adm-btn${value.moods.includes(m) ? " primary" : ""}`} aria-pressed={value.moods.includes(m)} onClick={() => toggle(m)}>{m}</button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }} aria-label="Energy">
        {ENERGIES.map((e) => (
          <button key={e} type="button" className={`adm-btn${value.energy === e ? " primary" : ""}`} aria-pressed={value.energy === e} onClick={() => onChange({ ...value, energy: e })}>{e}</button>
        ))}
      </div>
    </div>
  );
}
