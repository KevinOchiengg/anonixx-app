"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Send, Trash2, Users } from "lucide-react";
import { api } from "@/lib/api";
import { AgentFace, ago, type Agent, type Instruction } from "./shared";

const IDEAS = [
  "This week, focus on getting visitors from ",
  "Write 5 official drops about ",
  "Find out why signups dropped and tell me what to fix.",
  "Check the site after today's release and report anything broken.",
];

export default function Instructions({ agents, to, setTo, onChange }: {
  agents: Agent[]; to: string; setTo: (t: string) => void; onChange: () => void;
}) {
  const [items, setItems] = useState<Instruction[] | null>(null);
  const [view, setView] = useState<"open" | "done">("open");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const names = Object.fromEntries(agents.map((a) => [a.key, a.name]));

  const load = useCallback(() => {
    api<{ items: Instruction[] }>(`/admin/control/instructions?status=${view}`).then((r) => setItems(r.items)).catch((e) => setErr((e as Error).message));
  }, [view]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { box.current?.focus(); }, [to]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (text.trim().length < 2) return;
    setBusy(true); setErr("");
    try {
      await api("/admin/control/instructions", { body: { to, text: text.trim() } });
      setText(""); setView("open"); load(); onChange();
    } catch (e2) { setErr((e2 as Error).message); } finally { setBusy(false); }
  }
  async function withdraw(id: string) {
    await api(`/admin/control/instructions/${id}`, { method: "DELETE" }).catch(() => {});
    load(); onChange();
  }

  return (
    <div className="ctl-ins">
      <form className="ctl-compose" onSubmit={send}>
        <div className="ctl-to" role="radiogroup" aria-label="Send to">
          <button type="button" role="radio" aria-checked={to === "team"} className={to === "team" ? "on" : ""} onClick={() => setTo("team")}>
            <Users size={14} strokeWidth={2} /> Whole team
          </button>
          {agents.map((a) => (
            <button key={a.key} type="button" role="radio" aria-checked={to === a.key} className={to === a.key ? "on" : ""} onClick={() => setTo(a.key)}>
              {a.name}
            </button>
          ))}
        </div>
        <textarea ref={box} value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={2000}
          placeholder={to === "team" ? "Tell the whole team what matters this week…" : `What should ${names[to] || "this agent"} do next?`}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send(e); }} />
        <div className="ctl-compose-foot">
          <div className="ctl-ideas">{IDEAS.map((i) => <button key={i} type="button" onClick={() => { setText(i); box.current?.focus(); }}>{i.replace(/ $/, "…")}</button>)}</div>
          <button type="submit" className="adm-btn primary" disabled={busy || text.trim().length < 2}><Send size={14} strokeWidth={2} /> {busy ? "Sending…" : "Send"}</button>
        </div>
        <small className="ctl-hint">They read it at the start of their next run, then reply here.</small>
      </form>
      {err ? <p className="err">{err}</p> : null}

      <div className="ctl-filters">
        <div className="adm-seg-sm">
          <button type="button" className={view === "open" ? "on" : ""} onClick={() => setView("open")}>In progress</button>
          <button type="button" className={view === "done" ? "on" : ""} onClick={() => setView("done")}>Done</button>
        </div>
      </div>

      {!items ? <p className="ctl-quiet">Loading…</p> : !items.length ? (
        <div className="ctl-empty"><b>{view === "open" ? "No open instructions." : "Nothing finished yet."}</b><span>Anything you send shows here with the agents&apos; replies.</span></div>
      ) : (
        <ul className="ctl-thread">
          {items.map((i) => {
            const state = i.status === "done" ? "Done" : i.status === "working" ? "Working on it" : i.seen_by.length ? `Seen by ${i.seen_by.map((s) => names[s] || s).join(", ")}` : "Waiting for next run";
            return (
              <li key={i.id}>
                <div className="ctl-bubble me">
                  <header>
                    <span className="ctl-chip">{i.to === "team" ? "Whole team" : names[i.to] || i.to}</span>
                    <span className={`ctl-state s-${i.status}`}>{state}</span>
                    <small>{ago(i.created_at)}</small>
                    {i.status !== "done" ? <button type="button" className="ctl-icon sm" onClick={() => withdraw(i.id)} aria-label="Withdraw"><Trash2 size={14} strokeWidth={2} /></button> : null}
                  </header>
                  <p>{i.text}</p>
                </div>
                {(i.replies || []).map((r, n) => (
                  <div key={n} className="ctl-bubble them">
                    <AgentFace name={names[r.agent] || r.agent} id={r.agent} size={26} />
                    <div><b>{names[r.agent] || r.agent}</b> <small>{ago(r.at)}</small><p>{r.text}</p></div>
                  </div>
                ))}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
