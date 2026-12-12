"use client";
import { useCallback, useEffect, useState } from "react";
import { Activity as IcActivity, FileText, LayoutDashboard, MessagesSquare, Pencil, Power, Target, Users } from "lucide-react";
import { api } from "@/lib/api";
import { useAdminRole } from "@/components/admin/AdminShell";
import Reports from "@/components/admin/control/Reports";
import Today from "@/components/admin/control/Today";
import Team from "@/components/admin/control/Team";
import Activity from "@/components/admin/control/Activity";
import Instructions from "@/components/admin/control/Instructions";
import { askConfirm } from "@/lib/confirm";
import type { Item, Room } from "@/components/admin/control/shared";
import "@/app/control.css";

const TABS = [
  { id: "today", label: "Today", icon: LayoutDashboard },
  { id: "team", label: "Team", icon: Users },
  { id: "activity", label: "Activity", icon: IcActivity },
  { id: "messages", label: "Messages", icon: MessagesSquare },
  { id: "reports", label: "Drafts & reports", icon: FileText },
] as const;
type Tab = (typeof TABS)[number]["id"];

export default function ControlRoom() {
  const { isSuper } = useAdminRole();
  const [tab, setTabState] = useState<Tab>("today");
  const [room, setRoom] = useState<Room | null>(null);
  const [recent, setRecent] = useState<Item[] | null>(null);
  const [err, setErr] = useState("");
  const [agent, setAgent] = useState("");
  const [level, setLevel] = useState("");
  const [to, setTo] = useState("team");

  const setTab = (t: Tab) => {
    setTabState(t);
    const u = new URL(window.location.href);
    if (t === "today") u.searchParams.delete("tab"); else u.searchParams.set("tab", t);
    window.history.replaceState(null, "", u);
  };
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab") as Tab | null;
    if (t && TABS.some((x) => x.id === t)) setTabState(t);
  }, []);

  const load = useCallback(() => {
    api<Room>("/admin/control").then(setRoom).catch((e) => setErr((e as Error).message));
    api<{ items: Item[] }>("/admin/control/activity?limit=8").then((r) => setRecent(r.items)).catch(() => setRecent([]));
  }, []);
  useEffect(() => { if (isSuper) load(); }, [isSuper, load]);

  if (!isSuper) {
    return (
      <>
        <div className="adm-pagehead"><div><h2>Agent hub</h2><p>What your agents found, and their drafts waiting for a yes or no.</p></div></div>
        <Reports />
      </>
    );
  }

  const go = (t: "activity" | "team", filter?: string) => { if (filter) setLevel(filter); setTab(t); };

  return (
    <div className="ctl">
      <header className="ctl-head">
        <div>
          <h2>Control room</h2>
          <p>Your agent team runs Anonixx. You set the direction.</p>
        </div>
        {room ? <StopAll stopped={room.config.stopped} onDone={load} /> : null}
      </header>

      {room ? <Goal goal={room.config.goal} onDone={load} /> : null}

      <nav className="ctl-tabs" role="tablist">
        {TABS.map(({ id, label, icon: Icon }) => {
          const n = id === "activity" ? room?.needs_you : id === "messages" ? room?.team_open : 0;
          return (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>
              <Icon size={16} strokeWidth={2} /><span>{label}</span>{n ? <span className="ctl-count">{n}</span> : null}
            </button>
          );
        })}
      </nav>

      {err ? <p className="err">{err}</p> : null}
      {tab === "reports" ? <Reports /> : !room ? <div className="ctl-skeleton" aria-busy><i /><i /><i /><i /></div> : tab === "today" ? (
        <Today room={room} recent={recent} onPatch={load} go={go} />
      ) : tab === "team" ? (
        <Team room={room} onPatch={load} onMessage={(k) => { setTo(k); setTab("messages"); }} onActivity={(k) => { setAgent(k); setLevel(""); setTab("activity"); }} />
      ) : tab === "activity" ? (
        <Activity agents={room.agents} agent={agent} setAgent={setAgent} level={level} setLevel={setLevel} onChange={load} />
      ) : (
        <Instructions agents={room.agents} to={to} setTo={setTo} onChange={load} />
      )}
    </div>
  );
}

function StopAll({ stopped, onDone }: { stopped: boolean; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  async function flip() {
    if (!stopped && !(await askConfirm({
      title: "Stop the whole team?", message: "Every agent stops at the start of its next run until you start them again.",
      confirmLabel: "Stop all", tone: "danger", icon: "warning",
    }))) return;
    setBusy(true);
    try { await api("/admin/control/config", { method: "PUT", body: { stopped: !stopped } }); onDone(); } finally { setBusy(false); }
  }
  return (
    <button type="button" className={`ctl-power${stopped ? " off" : ""}`} onClick={flip} disabled={busy} aria-pressed={!stopped}>
      <Power size={16} strokeWidth={2} />
      <span><b>{stopped ? "Team stopped" : "Team running"}</b><small>{stopped ? "Tap to start" : "Tap to stop all"}</small></span>
    </button>
  );
}

function Goal({ goal, onDone }: { goal: string; onDone: () => void }) {
  const [edit, setEdit] = useState(false);
  const [val, setVal] = useState(goal);
  const [busy, setBusy] = useState(false);
  useEffect(() => setVal(goal), [goal]);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try { await api("/admin/control/config", { method: "PUT", body: { goal: val } }); setEdit(false); onDone(); } finally { setBusy(false); }
  }
  return (
    <section className="ctl-goal">
      <span className="ctl-goal-ic"><Target size={18} strokeWidth={2} /></span>
      {edit ? (
        <form onSubmit={save}>
          <input value={val} onChange={(e) => setVal(e.target.value)} maxLength={300} placeholder="Double Google visitors by the end of the month" aria-label="Team goal" autoFocus />
          <button type="submit" className="adm-btn primary" disabled={busy}>Save</button>
          <button type="button" className="adm-btn" onClick={() => { setVal(goal); setEdit(false); }}>Cancel</button>
        </form>
      ) : (
        <button type="button" className="ctl-goal-text" onClick={() => setEdit(true)}>
          <small>Team goal</small>
          <b>{goal || "Set one goal the whole team works toward"}</b>
          <Pencil size={14} strokeWidth={2} />
        </button>
      )}
    </section>
  );
}
