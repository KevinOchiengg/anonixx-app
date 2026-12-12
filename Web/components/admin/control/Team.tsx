"use client";
import { useState } from "react";
import { MessageSquarePlus, Pause, Play, ShieldAlert } from "lucide-react";
import { api } from "@/lib/api";
import { AgentFace, ago, AUTONOMY, schedule, status, type Agent, type Autonomy, type Room } from "./shared";

export default function Team({ room, onPatch, onMessage, onActivity }: {
  room: Room; onPatch: () => void; onMessage: (to: string) => void; onActivity: (agent: string) => void;
}) {
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");

  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key); setErr("");
    try { await fn(); onPatch(); } catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }
  const setAutonomy = (a: Agent, autonomy: Autonomy) =>
    run(a.key, () => api(`/admin/control/agents/${a.key}`, { method: "PUT", body: { autonomy } }));
  const togglePause = (a: Agent) =>
    run(a.key, () => api(`/admin/agents/${a.key}/pause`, { method: "PUT", body: { paused: !a.paused } }));

  return (
    <div className="cr-team">
      {err ? <p className="err">{err}</p> : null}
      <div className="cr-grid">
        {room.agents.map((a) => {
          const st = status(a, room.config.stopped);
          return (
            <article key={a.key} className="cr-agent">
              <header>
                <AgentFace name={a.name} id={a.key} />
                <div>
                  <h4>{a.name}</h4>
                  <span className={`cr-status ${st.tone}`}><i />{st.label}</span>
                </div>
                {a.days.length ? (
                  <button type="button" className="cr-icon" disabled={busy === a.key} onClick={() => togglePause(a)} aria-label={a.paused ? `Start ${a.name}` : `Pause ${a.name}`} title={a.paused ? "Start" : "Pause"}>
                    {a.paused ? <Play size={16} strokeWidth={2} /> : <Pause size={16} strokeWidth={2} />}
                  </button>
                ) : null}
              </header>
              <p className="cr-role">{a.role}</p>
              <p className="cr-when">{schedule(a)}</p>
              <button type="button" className="cr-last" onClick={() => onActivity(a.key)}>
                {a.last ? <><b>{a.last.title}</b><small>{ago(a.last.at)}</small></> : <small>Nothing logged yet</small>}
              </button>
              <div className="cr-dial" role="radiogroup" aria-label={`How freely ${a.name} acts`}>
                {AUTONOMY.map((o) => (
                  <button key={o.id} type="button" role="radio" aria-checked={a.autonomy === o.id} title={o.hint}
                    className={a.autonomy === o.id ? "on" : ""} disabled={busy === a.key} onClick={() => setAutonomy(a, o.id)}>
                    {o.label}
                  </button>
                ))}
              </div>
              <button type="button" className="cr-msg-btn" onClick={() => onMessage(a.key)}>
                <MessageSquarePlus size={15} strokeWidth={2} /> Message{a.open ? <span className="cr-count">{a.open}</span> : null}
              </button>
            </article>
          );
        })}
      </div>

      <section className="cr-card cr-red">
        <header><h3><ShieldAlert size={17} strokeWidth={2} /> Always asks you first</h3><small>Whatever the dial says</small></header>
        <ul>{room.red_list.map((r) => <li key={r}>{r}</li>)}</ul>
      </section>
    </div>
  );
}
