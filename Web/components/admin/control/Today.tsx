"use client";
import { useState } from "react";
import { ArrowDownRight, ArrowUpRight, BellRing, KeyRound, Wallet } from "lucide-react";
import { api } from "@/lib/api";
import { AgentFace, ago, delta, KIND_ICON, Spark, type Item, type Room } from "./shared";

const TILES = ["visitors", "signups", "watch_minutes", "knocks"];

export default function Today({ room, recent, onPatch, go }: {
  room: Room; recent: Item[] | null; onPatch: () => void; go: (tab: "activity" | "team", filter?: string) => void;
}) {
  const p = room.pulse;
  const names = Object.fromEntries(room.agents.map((a) => [a.key, a.name]));
  const label = Object.fromEntries(p.metrics.map((m) => [m.key, m.label]));
  const { budget_usd: budget, spent_usd: spent } = room.config;
  const used = budget ? Math.min(100, Math.round((spent / budget) * 100)) : 0;

  return (
    <div className="ctl-today">
      {!room.linked ? (
        <section className="ctl-setup">
          <span className="ctl-setup-ic"><KeyRound size={18} strokeWidth={2} /></span>
          <div>
            <b>Link your agents</b>
            <p>Add <code>AGENT_API_KEY</code> (any long random text) on Render, and the same value where the agents run. Until then they work, but can&apos;t read your instructions or log here.</p>
          </div>
        </section>
      ) : null}

      {room.needs_you ? (
        <button type="button" className="ctl-needs" onClick={() => go("activity", "needs_you")}>
          <span className="ctl-needs-ic"><BellRing size={20} strokeWidth={2} /></span>
          <span><b>{room.needs_you} waiting for you</b><small>Your agents need a yes or no</small></span>
          <span className="ctl-needs-go">Review</span>
        </button>
      ) : null}

      <section className="ctl-tiles">
        {TILES.map((k) => {
          const s = p.series[k] || [];
          const d = delta(s);
          return (
            <div key={k} className="ctl-tile">
              <span className="l">{label[k]}</span>
              <span className="v">{(s[s.length - 2] ?? 0).toLocaleString()}</span>
              <span className={`d${d === null ? "" : d >= 0 ? " up" : " down"}`}>
                {d === null ? "yesterday" : <>{d >= 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}{Math.abs(d)}% vs usual</>}
              </span>
              <Spark data={s.slice(0, -1)} up={d === null || d >= 0} />
            </div>
          );
        })}
      </section>

      <div className="ctl-cols">
        <section className="ctl-card">
          <header><h3>Unusual moves</h3><small>Yesterday vs the week before</small></header>
          {p.anomalies.length ? (
            <ul className="ctl-moves">
              {p.anomalies.map((a) => (
                <li key={a.key} className={a.change >= 0 ? "up" : "down"}>
                  {a.change >= 0 ? <ArrowUpRight size={16} strokeWidth={2} /> : <ArrowDownRight size={16} strokeWidth={2} />}
                  <span><b>{a.label}</b> {a.change >= 0 ? "up" : "down"} {Math.abs(a.change)}%</span>
                  <small>{a.value.toLocaleString()} vs {a.avg.toLocaleString()} usual</small>
                </li>
              ))}
            </ul>
          ) : <p className="ctl-quiet">Nothing unusual. Steady day.</p>}
          <div className="ctl-mini">
            {p.metrics.filter((m) => !TILES.includes(m.key)).map((m) => {
              const s = p.series[m.key] || [];
              return <span key={m.key}><small>{m.label}</small><b>{(s[s.length - 2] ?? 0).toLocaleString()}</b></span>;
            })}
          </div>
        </section>

        <section className="ctl-card">
          <header><h3>Latest from the team</h3><button type="button" className="ctl-link" onClick={() => go("activity")}>See all</button></header>
          {!recent ? <p className="ctl-quiet">Loading…</p> : recent.length ? (
            <ul className="ctl-feed">
              {recent.slice(0, 6).map((it) => {
                const Icon = KIND_ICON[it.kind];
                return (
                  <li key={it.id}>
                    <AgentFace name={names[it.agent] || it.agent} id={it.agent} size={30} />
                    <span><b>{it.title}</b><small>{names[it.agent] || it.agent} · {ago(it.created_at)}</small></span>
                    <Icon size={15} strokeWidth={2} className={`k-${it.level}`} />
                  </li>
                );
              })}
            </ul>
          ) : <p className="ctl-quiet">No activity yet. It shows here once the agents run.</p>}
        </section>

        <Budget budget={budget} spent={spent} used={used} onPatch={onPatch} />
      </div>
    </div>
  );
}

function Budget({ budget, spent, used, onPatch }: { budget: number | null; spent: number; used: number; onPatch: () => void }) {
  const [edit, setEdit] = useState(false);
  const [val, setVal] = useState(budget ? String(budget) : "");
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try { await api("/admin/control/config", { method: "PUT", body: { budget_usd: val ? Number(val) : 0 } }); setEdit(false); onPatch(); } finally { setBusy(false); }
  }
  return (
    <section className="ctl-card">
      <header><h3>Monthly budget</h3>{!edit ? <button type="button" className="ctl-link" onClick={() => setEdit(true)}>{budget ? "Change" : "Set"}</button> : null}</header>
      {edit ? (
        <form className="ctl-budget-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <span>$</span>
          <input inputMode="decimal" value={val} onChange={(e) => setVal(e.target.value.replace(/[^\d.]/g, ""))} placeholder="50" aria-label="Monthly budget in US dollars" autoFocus />
          <button type="submit" className="adm-btn primary" disabled={busy}>Save</button>
        </form>
      ) : budget ? (
        <>
          <div className="ctl-meter"><i style={{ width: `${used}%` }} className={used >= 90 ? "hot" : ""} /></div>
          <p className="ctl-budget"><Wallet size={15} strokeWidth={2} /> <b>${spent.toFixed(2)}</b> of ${budget} used this month. The team stops itself at the limit.</p>
        </>
      ) : <p className="ctl-quiet">No limit set. Set one so agent runs never surprise you.</p>}
    </section>
  );
}
