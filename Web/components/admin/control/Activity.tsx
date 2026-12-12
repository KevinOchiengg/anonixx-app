"use client";
import { useCallback, useEffect, useState } from "react";
import { Check, ExternalLink, RotateCcw, X } from "lucide-react";
import { api } from "@/lib/api";
import { Pager } from "../bits";
import { AgentFace, ago, KIND_ICON, type Agent, type Item } from "./shared";

type Page = { items: Item[]; total: number; skip: number; limit: number };
const LEVELS = [["", "All"], ["needs_you", "Needs you"], ["failed", "Problems"], ["done", "Done"]] as const;

function dayOf(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date(); y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" });
}

export default function Activity({ agents, agent, setAgent, level, setLevel, onChange }: {
  agents: Agent[]; agent: string; setAgent: (a: string) => void; level: string; setLevel: (l: string) => void; onChange: () => void;
}) {
  const [page, setPage] = useState<Page | null>(null);
  const [skip, setSkip] = useState(0);
  const [open, setOpen] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const names = Object.fromEntries(agents.map((a) => [a.key, a.name]));

  const load = useCallback(() => {
    const q = new URLSearchParams({ skip: String(skip), limit: "30", ...(agent ? { agent } : {}), ...(level ? { level } : {}) });
    api<Page>(`/admin/control/activity?${q}`).then(setPage).catch((e) => setErr((e as Error).message));
  }, [agent, level, skip]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setSkip(0); }, [agent, level]);

  async function act(it: Item, path: string, body?: object) {
    setBusy(it.id); setErr("");
    try { await api(`/admin/control/activity/${it.id}/${path}`, { body: body || {} }); load(); onChange(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }

  let lastDay = "";
  return (
    <div className="ctl-activity">
      <div className="ctl-filters">
        <div className="adm-seg-sm">
          {LEVELS.map(([id, l]) => <button key={id} type="button" className={level === id ? "on" : ""} onClick={() => setLevel(id)}>{l}</button>)}
        </div>
        <select className="adm-select" value={agent} onChange={(e) => setAgent(e.target.value)} aria-label="Agent">
          <option value="">Every agent</option>
          {agents.map((a) => <option key={a.key} value={a.key}>{a.name}</option>)}
        </select>
      </div>
      {err ? <p className="err">{err}</p> : null}
      {!page ? <p className="ctl-quiet">Loading…</p> : !page.items.length ? (
        <div className="ctl-empty"><b>{level === "needs_you" ? "Nothing waiting for you." : "Nothing here yet."}</b><span>Agent actions, reports and questions show up here as they happen.</span></div>
      ) : (
        <ol className="ctl-timeline">
          {page.items.map((it) => {
            const day = dayOf(it.created_at);
            const head = day !== lastDay ? (lastDay = day) : null;
            const Icon = KIND_ICON[it.kind];
            const asking = it.level === "needs_you" && !it.resolved_at;
            return (
              <li key={it.id} className={`lv-${it.level}${it.undone_at ? " undone" : ""}`}>
                {head ? <h4 className="ctl-day">{head}</h4> : null}
                <div className="ctl-entry">
                  <span className="ctl-dot"><Icon size={14} strokeWidth={2} /></span>
                  <div className="ctl-body">
                    <button type="button" className="ctl-entry-head" onClick={() => setOpen(open === it.id ? "" : it.id)} aria-expanded={open === it.id}>
                      <b>{it.title}</b>
                      <span className="ctl-meta">
                        <AgentFace name={names[it.agent] || it.agent} id={it.agent} size={18} />
                        {names[it.agent] || it.agent} · {ago(it.created_at)}
                        {it.undone_at ? <em>undone</em> : it.resolved_at ? <em>{it.decision === "approve" ? "approved" : "declined"}</em> : null}
                      </span>
                    </button>
                    {open === it.id && it.detail ? <pre className="ctl-detail">{it.detail}</pre> : null}
                    {asking || (it.undo && !it.undone_at) || it.link ? (
                      <div className="ctl-entry-actions">
                        {asking ? (
                          <>
                            <button type="button" className="adm-btn primary" disabled={busy === it.id} onClick={() => act(it, "resolve", { decision: "approve" })}><Check size={14} /> Yes, do it</button>
                            <button type="button" className="adm-btn" disabled={busy === it.id} onClick={() => act(it, "resolve", { decision: "reject" })}><X size={14} /> No</button>
                          </>
                        ) : null}
                        {it.undo && !it.undone_at ? <button type="button" className="adm-btn" disabled={busy === it.id} onClick={() => act(it, "undo")}><RotateCcw size={14} /> Undo</button> : null}
                        {it.link ? <a className="ctl-link" href={it.link} target={it.link.startsWith("http") ? "_blank" : undefined} rel="noopener noreferrer">Open <ExternalLink size={13} /></a> : null}
                      </div>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {page && page.total > page.limit ? <Pager skip={page.skip} limit={page.limit} total={page.total} onSkip={setSkip} /> : null}
    </div>
  );
}
