"use client";
/** Rooms, built like a messenger home: Chats (everyone you're connected with), Knocks (who's at
 * your door; your sent knocks too) and Calls (the log).
 * Each chat's ⌄ menu (or right-click) pins, mutes or archives it. The ⋮ menu has Archived
 * and every Room setting.
 * ?tab=chats|knocks|sent|calls (old connections / requests still work; updates / live / myroom open Chats). */
import { useKept } from "@/lib/pageMemory";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { callsApi, callInfo } from "@/lib/calls";
import { chatsApi, chatTime, type Chat } from "@/lib/chats";
import AppShell from "./AppShell";
import CallRoom, { type CallInfo } from "./CallRoom";
import RoomSettingsMenu from "./rooms/RoomSettingsMenu";
import { CallsPanel, ChatRow, Icon, PickChats } from "./rooms/Messenger";
import AuthorAvatar from "@/components/AuthorAvatar";
import { askConfirm } from "@/lib/confirm";

type Req = {
  id: string;
  target_type: string;
  target_id: string;
  confession_snippet: string;
  requester_id: string;
  requester_anonymous_name: string;
  requester_avatar_url?: string | null;
  requester_gender?: string | null;
  pitch?: string | null;
  intents?: string[];
  media_url?: string | null;
  media_type?: string | null;
  created_at?: string;
};
type Sent = {
  id: string; target_type: string; status: string; connection_id: string | null; target_id: string;
  owner_id: string; owner_anonymous_name?: string; owner_avatar_url?: string | null; owner_gender?: string | null;
};

// A sent knock's status, in one line.
const SENT_STATUS: Record<string, string> = {
  pending: "Waiting for them to accept",
  accepted: "Accepted",
  declined: "Not accepted · coins back",
  expired: "No answer · coins back",
  cancelled: "Cancelled · coins back",
};

// One person in the knock lists: tap to peek at their Room, actions on the right.
function Person({ id, name, avatar, gender, meta, children }: { id: string; name?: string; avatar?: string | null; gender?: string | null; meta: string; children: React.ReactNode }) {
  const router = useRouter();
  const open = () => router.push(`/room/${id}`);
  return (
    <div className="lr-row" role="button" tabIndex={0} onClick={open} onKeyDown={(e) => e.key === "Enter" && open()}>
      <span className="lr-ava">
        <span>{avatar ? <Image src={avatar} alt="" width={48} height={48} /> : <AuthorAvatar seed={id} name={name || "A"} gender={gender} size={48} />}</span>
      </span>
      <span className="lr-main">
        <b>{name || "Anonymous"}</b>
        <small className="muted">{meta}</small>
      </span>
      <span className="lr-acts" onClick={(e) => e.stopPropagation()}>{children}</span>
    </div>
  );
}
type View = "chats" | "knocks" | "sent" | "calls" | "archived";
type Tab = "chats" | "knocks" | "calls";
const TABS: [Tab, string][] = [["chats", "Chats"], ["knocks", "Knocks"], ["calls", "Calls"]];
const FILTERS = [["all", "All"], ["unread", "Unread"]] as const;
type Filter = (typeof FILTERS)[number][0];
const FROM_QS: Record<string, View> = {
  chats: "chats", connections: "chats", updates: "chats", live: "chats", myroom: "chats",
  knocks: "knocks", requests: "knocks", sent: "sent", calls: "calls", archived: "archived",
};

function Knocks({ view, setView, reqs, sent, reload }: { view: "knocks" | "sent"; setView: (v: View) => void; reqs: Req[] | null; sent: Sent[] | null; reload: () => void }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const mark = (id: string, on: boolean) => setBusy((p) => { const n = new Set(p); if (on) n.add(id); else n.delete(id); return n; });
  useEffect(() => { if (!note) return; const t = window.setTimeout(() => setNote(""), 3500); return () => window.clearTimeout(t); }, [note]);

  async function accept(r: Req) {
    mark(r.id, true); setError("");
    try {
      const d = await api<{ connection_id?: string }>(`/unlock-requests/${r.id}/accept`, { method: "POST" });
      if (d.connection_id) router.push(`/chat/${d.connection_id}`);
      else { setNote("Accepted. They're inside your Room."); reload(); }
    } catch (e) { setError((e as Error).message || "Could not let them in right now."); } finally { mark(r.id, false); }
  }
  async function decline(r: Req) {
    mark(r.id, true); setError("");
    try { await api(`/unlock-requests/${r.id}/decline`, { method: "POST" }); reload(); } catch { setError("Could not decline right now."); } finally { mark(r.id, false); }
  }
  async function cancel(s: Sent) {
    mark(s.id, true);
    try { await api(`/unlock-requests/${s.id}/cancel`, { method: "POST" }); reload(); } catch (e) { setError((e as Error).message); } finally { mark(s.id, false); }
  }
  async function resend(s: Sent) {
    mark(s.id, true);
    try {
      await api("/unlock-requests", { body: { target_type: s.target_type, target_id: s.target_id, payment_method: "coins", via_profile: true } });
      setNote("Knock sent again."); reload();
    } catch (e) { setError((e as Error).message); } finally { mark(s.id, false); }
  }

  const pendingSent = (sent || []).filter((s) => s.status === "pending").length;
  return (
    <div>
      <div className="u-segs">
        <button className={`u-seg${view === "knocks" ? " on" : ""}`} onClick={() => setView("knocks")}>Received{reqs?.length ? ` · ${reqs.length}` : ""}</button>
        <button className={`u-seg${view === "sent" ? " on" : ""}`} onClick={() => setView("sent")}>Sent{pendingSent ? ` · ${pendingSent}` : ""}</button>
      </div>
      {note ? <div className="ok pad">{note}</div> : null}
      {error ? <div className="err pad">{error}</div> : null}
      {view === "knocks" ? (
        reqs === null ? <p className="muted center">Loading…</p> : reqs.length === 0 ? (
          <div className="rx-empty">
            <span className="rx-door" aria-hidden><i /></span>
            <b>Nobody at the door yet</b>
            <p>Post something tonight. The knocks land here.</p>
            <Link href="/compose" className="u-cta">Post something</Link>
          </div>
        ) : (
          <div className="lr-list">
            {reqs.map((r) => (
              <Person key={r.id} id={r.requester_id} name={r.requester_anonymous_name} avatar={r.requester_avatar_url} gender={r.requester_gender} meta={`Knocked ${chatTime(r.created_at || null)}`}>
                <button className="d" disabled={busy.has(r.id)} onClick={() => decline(r)}>Decline</button>
                <button className="a" disabled={busy.has(r.id)} onClick={() => accept(r)}>{busy.has(r.id) ? "…" : "Accept"}</button>
              </Person>
            ))}
          </div>
        )
      ) : sent === null ? <p className="muted center">Loading…</p> : sent.length === 0 ? (
        <div className="u-empty">No knocks sent. Found someone you can&apos;t stop thinking about? Knock.</div>
      ) : (
        <div className="lr-list">
          {sent.map((s) => (
            <Person key={s.id} id={s.owner_id} name={s.owner_anonymous_name} avatar={s.owner_avatar_url} gender={s.owner_gender} meta={SENT_STATUS[s.status] || s.status}>
              {s.status === "pending" ? <button className="d" disabled={busy.has(s.id)} onClick={() => cancel(s)}>Cancel</button> : null}
              {s.status === "accepted" && s.connection_id ? <Link className="a" href={`/chat/${s.connection_id}`}>Chat</Link> : null}
              {s.status === "declined" ? <button className="a" disabled={busy.has(s.id)} onClick={() => resend(s)}>Knock again</button> : null}
            </Person>
          ))}
        </div>
      )}
    </div>
  );
}


export default function InboxPage() {
  const router = useRouter();
  const [view, setViewState] = useKept<View>("view", "chats");
  const [chats, setChats] = useState<Chat[] | null>(null);
  const [reqs, setReqs] = useState<Req[] | null>(null);
  const [sent, setSent] = useState<Sent[] | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useKept<Filter>("filter", "all");
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useKept("query", "");
  const [menu, setMenu] = useState(false);
  const [settings, setSettings] = useState(false);
  const [picker, setPicker] = useState<"chat" | "call" | null>(null);
  const [call, setCall] = useState<CallInfo | null>(null);
  const [missed, setMissed] = useState(0);
  const [callsKey, setCallsKey] = useState(0);

  const setView = useCallback((v: View) => {
    setViewState(v);
    window.history.replaceState(null, "", `/inbox?tab=${v}`);
  }, []);

  const load = useCallback(async () => {
    try {
      const [c, r, s] = await Promise.all([
        chatsApi.list(),
        api<{ requests: Req[] }>("/unlock-requests/incoming"),
        api<{ requests: Sent[] }>("/unlock-requests/sent"),
      ]);
      setChats(c.connections);
      setReqs(r.requests);
      setSent(s.requests);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => { void load(); const t = window.setInterval(load, 15000); return () => window.clearInterval(t); }, [load]);

  // Missed calls since you last looked at Calls.
  useEffect(() => {
    if (view === "calls") { setMissed(0); return; }
    chatsApi.callHistory().then((h) => {
      let seen = "";
      try { seen = localStorage.getItem("rooms_calls_seen_at") || ""; } catch { /* private mode */ }
      setMissed(h.calls.filter((c) => c.missed && (!seen || c.started_at > seen)).length);
    }).catch(() => {});
  }, [view]);

  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    const t = qs.get("tab");
    if (t && FROM_QS[t]) setViewState(FROM_QS[t]);
    // From a knock push: Accept lands on ?accept=, a plain tap on ?request=.
    const acc = qs.get("accept");
    const req = qs.get("request");
    if (acc) {
      api<{ connection_id?: string }>(`/unlock-requests/${acc}/accept`, { method: "POST" })
        .then((d) => router.replace(d.connection_id ? `/chat/${d.connection_id}` : "/inbox?tab=knocks"))
        .catch(() => { setViewState("knocks"); router.replace("/inbox?tab=knocks"); });
    } else if (req) {
      api<{ requests: Req[] }>("/unlock-requests/incoming")
        .then((d) => { const r = d.requests.find((x) => x.id === req); if (r) router.replace(`/room/${r.requester_id}`); else setViewState("knocks"); })
        .catch(() => setViewState("knocks"));
    }
  }, [router]);

  async function setPrefs(c: Chat, body: { pinned?: boolean; archived?: boolean; mute?: string }) {
    setError("");
    try {
      const p = await chatsApi.prefs(c.id, body);
      setChats((x) => (x || []).map((y) => (y.id === c.id ? { ...y, ...p } : y)));
      void load();
    } catch (e) { setError((e as Error).message); }
  }

  async function startCall(c: Chat, video: boolean) {
    setPicker(null); setError("");
    try { setCall(callInfo(await callsApi.direct(c.id, video), { other: { name: c.other_anonymous_name, avatar_url: c.other_avatar_url } })); }
    catch (e) { setError((e as Error).message); }
  }

  const inbox = useMemo(() => (chats || []).filter((c) => !c.archived), [chats]);
  const archived = useMemo(() => (chats || []).filter((c) => c.archived), [chats]);
  const unreadChats = inbox.filter((c) => c.unread_count > 0).length;
  const q = query.trim().toLowerCase();
  const shown = useMemo(() => {
    const base = view === "archived" ? archived : q ? chats || [] : inbox;
    return base.filter((c) => {
      if (filter === "unread" && !(c.unread_count > 0)) return false;
      if (!q) return true;
      return c.other_anonymous_name?.toLowerCase().includes(q) || c.last_message?.toLowerCase().includes(q) || c.confession?.toLowerCase().includes(q);
    });
  }, [chats, inbox, archived, filter, q, view]);

  const tab: Tab | null = view === "sent" ? "knocks" : view === "archived" ? null : (view as Tab);

  // Swipe left or right across the list to move between Chats, Knocks and Calls.
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const [slide, setSlide] = useState<"left" | "right" | null>(null);
  const swipeStart = (e: React.TouchEvent) => {
    const t = e.target as HTMLElement;
    swipe.current = searching || !tab || t.closest("input, textarea, .mx-chips") ? null
      : { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };
  const swipeEnd = (e: React.TouchEvent) => {
    const start = swipe.current;
    swipe.current = null;
    if (!start || !tab) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const next = TABS[TABS.findIndex(([k]) => k === tab) + (dx < 0 ? 1 : -1)];
    if (!next) return;
    setSlide(dx < 0 ? "right" : "left");
    setView(next[0]);
  };
  const counts: Record<Tab, number> = { chats: unreadChats, knocks: reqs?.length || 0, calls: missed };

  const right = searching ? null : (
    <>
      <button className="u-icon" onClick={() => { setSearching(true); setView("chats"); }} aria-label="Search chats">{Icon.search(19)}</button>
      <span className="mx-menu-wrap">
        <button className="u-icon" onClick={() => setMenu((m) => !m)} aria-label="More options" aria-expanded={menu}>{Icon.dots(19)}</button>
        {menu ? (
          <>
            <div className="mx-scrim" onClick={() => setMenu(false)} />
            <div className="mx-menu right" role="menu" onClick={() => setMenu(false)}>
              {view === "calls" ? <button role="menuitem" onClick={async () => { if (await askConfirm({ title: "Clear your call log?", message: "It's only cleared for you.", confirmLabel: "Clear", tone: "danger", icon: "delete" })) { await chatsApi.clearCalls().catch(() => {}); setCallsKey((k) => k + 1); } }}>Clear call log</button> : null}
              <button role="menuitem" onClick={() => setView("archived")}>Archived{archived.length ? ` (${archived.length})` : ""}</button>
              <button role="menuitem" onClick={() => setSettings(true)}>Room settings</button>
            </div>
          </>
        ) : null}
      </span>
    </>
  );

  const chatsList = (
    <div>
      {view === "archived" ? <button className="mx-backrow" onClick={() => setView("chats")}>{Icon.back(18)} Archived</button> : null}
      {!q && view === "chats" ? (
        <div className="mx-chips">
          {FILTERS.map(([k, label]) => (
            <button key={k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>{label}{k === "unread" && unreadChats ? ` ${unreadChats}` : ""}</button>
          ))}
        </div>
      ) : null}
      {!q && view === "chats" && archived.length ? (
        <button className="mx-row mx-util" onClick={() => setView("archived")}>
          <span className="mx-util-ic">{Icon.archive(20)}</span><b>Archived</b>
          {archived.some((c) => c.unread_count > 0) ? <em>{archived.filter((c) => c.unread_count > 0).length}</em> : null}
        </button>
      ) : null}
      {!q && view === "chats" && reqs?.length ? (
        <button className="mx-row mx-util" onClick={() => setView("knocks")}>
          <span className="mx-util-ic hot">{Icon.door(20)}</span>
          <span className="mx-body"><b>{reqs.length === 1 ? "1 person is knocking" : `${reqs.length} people are knocking`}</b><small>{reqs.slice(0, 3).map((r) => r.requester_anonymous_name || "Someone").join(", ")} · click to answer</small></span>
        </button>
      ) : null}
      {view === "archived" && archived.length ? <p className="mx-note center">These chats stay archived when new messages arrive.</p> : null}
      {chats === null ? <p className="muted center">Loading…</p> : shown.length === 0 ? (
        q ? <div className="u-empty">No chats match “{query.trim()}”.</div>
          : view === "archived" ? <div className="rx-empty"><b>No archived chats</b><p>Archive a chat to tuck it away here.</p></div>
          : filter !== "all" ? <div className="u-empty">You’re all caught up.</div>
          : (
            <div className="rx-empty">
              <b>No chats yet</b>
              <p>Let someone in, or go knock. Every conversation lives here.</p>
              {reqs?.length ? <button className="u-cta" onClick={() => setView("knocks")}>Answer {reqs.length} at your door</button> : <Link href="/" className="u-cta">Find someone on the feed</Link>}
            </div>
          )
      ) : (
        <ul className="mx-list">
          {shown.map((c) => <ChatRow key={c.id} c={c} href={`/chat/${c.id}`} onPrefs={setPrefs} />)}
        </ul>
      )}
      {chats && inbox.length && view === "chats" ? <p className="mx-foot">Only the two of you can read a chat.</p> : null}
    </div>
  );

  const fab = view === "chats" ? { label: "New chat", icon: Icon.chat(22), on: () => setPicker("chat") }
    : view === "calls" ? { label: "New call", icon: Icon.phone(22), on: () => setPicker("call") } : null;

  return (
    <AppShell title="" right={right}>
      <div className="mx-page">
        {searching ? (
          <div className="mx-searchbar">
            <button onClick={() => { setSearching(false); setQuery(""); }} aria-label="Close search">{Icon.back(19)}</button>
            <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search chats…" aria-label="Search chats" />
            {query ? <button onClick={() => setQuery("")} aria-label="Clear">{Icon.close(17)}</button> : null}
          </div>
        ) : (
          <nav className="mx-tabs" role="tablist" aria-label="Rooms">
            {TABS.map(([k, label]) => {
              const n = counts[k];
              return (
                <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => { setSlide(null); setView(k); }}>
                  {label}
                  {n ? <b className={k === "knocks" ? "hot" : ""}>{n > 99 ? "99+" : n}</b> : null}
                </button>
              );
            })}
          </nav>
        )}
        {error ? <div className="err pad">{error}</div> : null}
        <div className={`mx-pane${slide ? ` from-${slide}` : ""}`} key={tab || view} onTouchStart={swipeStart} onTouchEnd={swipeEnd}>
          {view === "chats" || view === "archived" ? chatsList : null}
          {view === "knocks" || view === "sent" ? <Knocks view={view} setView={setView} reqs={reqs} sent={sent} reload={load} /> : null}
          {view === "calls" ? <CallsPanel refreshKey={callsKey} /> : null}
        </div>
        {fab && !searching ? <button className="mx-fab" onClick={fab.on} aria-label={fab.label} title={fab.label}>{fab.icon}</button> : null}
      </div>
      {picker === "chat" ? (
        <PickChats
          mode="open" title="New chat" onClose={() => setPicker(null)}
          onOpen={(c) => router.push(`/chat/${c.id}`)}
          extras={[
            { label: "Find someone new", hint: "Browse the feed and knock on a Room", icon: Icon.compass(20), href: "/" },
          ]}
        />
      ) : null}
      {picker === "call" ? <PickChats mode="call" title="New call" onClose={() => setPicker(null)} onCall={startCall} /> : null}
      {call ? <CallRoom info={call} onClose={() => { setCall(null); setCallsKey((k) => k + 1); }} /> : null}
      {settings ? <RoomSettingsMenu onClose={() => setSettings(false)} /> : null}
    </AppShell>
  );
}
