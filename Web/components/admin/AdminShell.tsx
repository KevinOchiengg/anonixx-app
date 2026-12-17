"use client";
import { createContext, useContext, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  IcDash, IcPost, IcUsers, IcPosts, IcShield, IcRefund, IcChat, IcMegaphone, IcAdvertisers, IcMusic,
  IcMenu, IcBell, IcClose, IcEye, IcTrendUp, IcCoin, IcPulse, IcBot, IcList, IcKnock, IcLive, IcCaptions, IcSearch,
} from "./adminicons";
import { useKeepPlace } from "./keepPlace";
import { useLiveCount } from "@/lib/liveCount";
import CommandPalette from "./CommandPalette";
import "../../app/admin.css";
import { Wordmark } from "../Wordmark";

// `scope` = what the admin's role must cover (Backend/app/dependencies.py ADMIN_ROLES);
// superOnly = super admin only. Items an admin can't use are hidden.
type NavItem = { href: string; label: string; icon: React.ReactNode; superOnly?: boolean; scope?: string };
const HOME: NavItem = { href: "/admin", label: "Needs you", icon: <IcDash /> };
const GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: "Content",
    items: [
      { href: "/admin/post", label: "Post a drop", icon: <IcPost />, scope: "content" },
      { href: "/admin/posts", label: "Posts", icon: <IcPosts /> },
      { href: "/admin/sounds", label: "Sounds", icon: <IcMusic />, scope: "content" },
      { href: "/admin/captions", label: "Captions", icon: <IcCaptions />, superOnly: true },
      { href: "/admin/search", label: "Search tools", icon: <IcSearch />, scope: "content" },
      { href: "/admin/agents", label: "Control room", icon: <IcBot />, scope: "content" },
    ],
  },
  {
    title: "Safety",
    items: [
      { href: "/admin/moderation", label: "Moderation", icon: <IcShield />, scope: "moderation" },
      { href: "/admin/refunds", label: "Refunds", icon: <IcRefund />, scope: "finance" },
    ],
  },
  {
    title: "People",
    items: [
      { href: "/admin/users", label: "Users", icon: <IcUsers /> },
      { href: "/admin/support", label: "Support", icon: <IcChat />, scope: "support" },
      { href: "/admin/linkups", label: "Link ups", icon: <IcKnock />, superOnly: true },
      { href: "/admin/lives", label: "Lives", icon: <IcLive /> },
    ],
  },
  {
    title: "Money & growth",
    items: [
      { href: "/admin/money", label: "Money", icon: <IcCoin />, scope: "finance" },
      { href: "/admin/visitors", label: "Visitors", icon: <IcEye />, superOnly: true },
      { href: "/admin/growth", label: "Growth", icon: <IcTrendUp />, scope: "growth" },
      { href: "/admin/ads", label: "Ads", icon: <IcMegaphone />, superOnly: true },
      { href: "/admin/advertisers", label: "Advertisers", icon: <IcAdvertisers />, superOnly: true },
    ],
  },
  {
    title: "System",
    items: [
      { href: "/admin/alerts", label: "System", icon: <IcPulse /> },
      { href: "/admin/audit", label: "Activity log", icon: <IcList />, superOnly: true },
    ],
  },
];

// Views inside merged pages, so search can jump straight to them.
const EXTRA: NavItem[] = [
  { href: "/admin/refunds?tab=board", label: "Refund board", icon: null, scope: "finance" },
  { href: "/admin/moderation?tab=deception", label: "Deception reports", icon: null, scope: "moderation" },
  { href: "/admin/moderation?tab=photos+%26+videos", label: "Photos & videos to check", icon: null, scope: "moderation" },
  { href: "/admin/alerts?tab=health", label: "System health", icon: null, scope: "system" },
];

type Role = { isSuper: boolean; can: (scope: string) => boolean };
const RoleCtx = createContext<Role>({ isSuper: false, can: () => false });
export const useAdminRole = () => useContext(RoleCtx);

export type Needs = {
  alerts: number; media?: number; reports?: number; flagged?: number; deception?: number; chats?: number; refunds?: number; failed?: number;
  today: { active: number; signups: number; drops: number };
};
const NeedsCtx = createContext<Needs | null>(null);
export const useNeeds = () => useContext(NeedsCtx);
const THEME_KEY = "anonixx_adm_theme";

// Shown while /admin/me answers.
function GateLoader() {
  return <div className="adm-load" role="status" aria-label="Checking admin access"><span className="adm-load-bar" /></div>;
}

export default function AdminShell({ children }: { children: React.ReactNode }) {
  const { user, ready } = useAuth();
  const path = usePathname() || "/admin";
  const router = useRouter();
  useKeepPlace(path);
  const [state, setState] = useState<"checking" | "ok" | "login" | "denied">("checking");
  const [isSuper, setIsSuper] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState<"" | "bell">("");
  const [cmd, setCmd] = useState(false);
  const [needs, setNeeds] = useState<Needs | null>(null);
  const [scopes, setScopes] = useState<string[]>(["*"]);
  const liveNow = useLiveCount(state === "ok" && isSuper);
  const can = (n: NavItem) => (n.superOnly ? isSuper : !n.scope || scopes.includes("*") || scopes.includes(n.scope));

  useEffect(() => {
    try {
      const t = JSON.parse(localStorage.getItem(THEME_KEY) || "{}");
      if (t.collapsed) setCollapsed(true);
    } catch {}
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (!loaded) return;
    try { localStorage.setItem(THEME_KEY, JSON.stringify({ collapsed })); } catch {}
  }, [loaded, collapsed]);
  useEffect(() => { setOpen(false); setPanel(""); }, [path]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setCmd((c) => !c); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (!user) { setState("login"); return; }
    let live = true;
    api<{ is_super_admin: boolean }>("/admin/me")
      .then((r) => { if (live) { setIsSuper(Boolean(r.is_super_admin)); setState("ok"); } })
      // 401 = signed out or expired token: sign in again. Anything else = not an admin.
      .catch((e) => { if (live) setState((e as { status?: number }).status === 401 ? "login" : "denied"); });
    return () => { live = false; };
  }, [ready, user]);

  useEffect(() => {
    if (state !== "ok") return;
    let live = true;
    api<{ scopes: string[] }>("/admin/me/scopes").then((r) => { if (live) setScopes(r.scopes); }).catch(() => {});
    const load = () => api<Needs>("/admin/needs-you").then((r) => { if (live) setNeeds(r); }).catch(() => {});
    load();
    const t = window.setInterval(load, 30000);
    return () => { live = false; window.clearInterval(t); };
  }, [state]);

  // No gate screen: signed out goes straight to sign in (and back here after);
  // a signed-in account without admin access goes to the feed.
  useEffect(() => {
    if (state === "login") router.replace(`/login?next=${encodeURIComponent(path + window.location.search)}`);
    else if (state === "denied") router.replace("/");
  }, [state, path, router]);

  if (state !== "ok") return <div className="adm"><GateLoader /></div>;

  const n = needs;
  const counts: Record<string, number> = {
    "/admin/moderation": (n?.media || 0) + (n?.reports || 0),
    "/admin/refunds": n?.refunds || 0,
    "/admin/support": n?.chats || 0,
    "/admin/alerts": n?.alerts || 0,
    "/admin/post": n?.failed || 0,
  };
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const active = (href: string) => (href === "/admin" ? path === "/admin" : path === href || path.startsWith(`${href}/`));
  const badge = (href: string) => (href === "/admin" ? total : counts[href] || 0);
  const initial = (user?.anonymous_name || user?.email || "A").charAt(0).toUpperCase();

  return (
    <RoleCtx.Provider value={{ isSuper, can: (sc) => scopes.includes("*") || scopes.includes(sc) }}>
    <NeedsCtx.Provider value={needs}>
      <div className="adm" data-collapsed={collapsed ? "1" : "0"} data-open={open ? "1" : "0"}>
        <div className="adm-backdrop" onClick={() => setOpen(false)} />
        <aside className="adm-side">
          <div className="adm-sidehead">
            <Link href="/" className="adm-brand" title="Home feed" aria-label="Anonixx home feed"><img src="/icon.png" alt="" className="mark" /><Wordmark height={22} ink="currentColor" /></Link>
            <button type="button" className="adm-iconbtn adm-only-mobile" onClick={() => setOpen(false)} aria-label="Close menu"><IcClose /></button>
          </div>
          <button type="button" className="adm-find" onClick={() => setCmd(true)}>
            <IcSearch /><span>Find anything</span><kbd>Ctrl K</kbd>
          </button>
          <nav className="adm-sidenav" aria-label="Admin">
            <div className="adm-group">
              <Link href={HOME.href} className={`adm-home${active(HOME.href) ? " on" : ""}`}>
                <span className="ic">{HOME.icon}</span>
                <span className="lb">{HOME.label}</span>
                {total > 0 ? <span className="bd">{total > 99 ? "99+" : total}</span> : null}
              </Link>
            </div>
            {GROUPS.filter((g) => g.items.some(can)).map((g) => (
              <div key={g.title} className="adm-group">
                <div className="adm-grouptitle">{g.title}</div>
                {g.items.filter(can).map((n) => {
                  const b = badge(n.href);
                  const isLive = n.href === "/admin/visitors";
                  const title = isLive ? `${n.label}: ${liveNow} online now` : n.label;
                  return (
                    <Link key={n.href} href={isLive ? `${n.href}?tab=live` : n.href} className={active(n.href) ? "on" : ""} title={title}>
                      <span className="ic">{n.icon}</span>
                      <span className="lb">{n.label}</span>
                      {isLive ? <span className={`bd live${liveNow ? "" : " none"}`} aria-label={`${liveNow} online now`}>{liveNow > 999 ? "999+" : liveNow}</span>
                        : b > 0 ? <span className="bd">{b}</span> : null}
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>
        </aside>

        <div className="adm-wrap">
          <header className="adm-top">
            <button
              type="button"
              className="adm-iconbtn"
              aria-label="Toggle menu"
              onClick={() => (window.matchMedia("(min-width: 900px)").matches ? setCollapsed((c) => !c) : setOpen(true))}
            ><IcMenu /></button>
            <button type="button" className="adm-cmd-open" onClick={() => setCmd(true)} aria-label="Search admin"><span>Search…</span><kbd>Ctrl K</kbd></button>
            <div className="adm-spacer" />
            <div className="adm-pop">
              <button type="button" className="adm-iconbtn" aria-label="Alerts" onClick={() => setPanel(panel === "bell" ? "" : "bell")}>
                <IcBell />{total > 0 ? <span className="dot">{total > 9 ? "9+" : total}</span> : null}
              </button>
              {panel === "bell" ? (
                <div className="adm-menu">
                  <b>Needs you</b>
                  {n?.media != null ? <Link href="/admin/moderation?tab=photos+%26+videos"><span>Photos &amp; videos to check</span><em>{n.media}</em></Link> : null}
                  {n?.reports != null ? <Link href="/admin/moderation"><span>Reports</span><em>{n.reports}</em></Link> : null}
                  {n?.chats != null ? <Link href="/admin/support"><span>Unread chats</span><em>{n.chats}</em></Link> : null}
                  {n?.refunds != null ? <Link href="/admin/refunds"><span>Pending refunds</span><em>{n.refunds}</em></Link> : null}
                  <Link href="/admin/alerts"><span>System alerts</span><em>{n?.alerts ?? 0}</em></Link>
                </div>
              ) : null}
            </div>
            <span className="adm-role">{isSuper ? "Super admin" : "Admin"}</span>
            <span className="adm-avatar" aria-hidden>{initial}</span>
          </header>
          <main className="adm-main">{children}</main>
        </div>
        <CommandPalette pages={[HOME, ...GROUPS.flatMap((g) => g.items.map((i) => ({ ...i, group: g.title }))), ...EXTRA].filter(can)} open={cmd} onClose={() => setCmd(false)} />

      </div>
    </NeedsCtx.Provider>
    </RoleCtx.Provider>
  );
}
