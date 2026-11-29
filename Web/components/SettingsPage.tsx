"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import AppShell from "./AppShell";
import { disablePush, enablePush, pushEnabled, pushSupported } from "@/lib/push";
import { Ban, Bell, Radio, Bookmark, ChevronRight, Coins, FileText, Flag, Gift, Headphones, LayoutList, Lock, LogOut, MapPin, Megaphone, MessageCircle, ShieldCheck, ShieldEllipsis, ShoppingBag, Trash2, Wallet } from "lucide-react";
import MenuList from "./MenuList";
import AuthorAvatar from "@/components/AuthorAvatar";


function Inner() {
  const { user, logout, refresh } = useAuth();
  // Read after mount: the country cookie isn't available during server render.
  const router = useRouter();
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const [adult, setAdult] = useState(false);
  const [delPw, setDelPw] = useState("");
  const [delOpen, setDelOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pushOn, setPushOn] = useState(false);
  const [canPush, setCanPush] = useState(false);

  useEffect(() => {
    setCanPush(pushSupported());
    pushEnabled().then(setPushOn).catch(() => {});
  }, []);

  useEffect(() => {
    if (user && location.hash === "#delete") openDelete();
  }, [user]);

  async function togglePush() {
    say("");
    try {
      if (pushOn) { await disablePush(); setPushOn(false); say("Notifications off on this browser."); }
      else { await enablePush(); setPushOn(true); say("Notifications on. We will never show message content."); }
    } catch (x) {
      say("", (x as Error).message);
    }
  }

  const say = (n: string, e = "") => { setNote(n); setErr(e); };

  async function verifyAge(e: React.FormEvent) {
    e.preventDefault();
    say("");
    try {
      await api("/users/me/verify-age", { body: { adult_confirmed: true } });
      await refresh();
      say("Age confirmed. Mature posts are now available.");
    } catch (x) {
      say("", (x as Error).message);
    }
  }

  function openDelete() {
    setDelOpen(true);
    requestAnimationFrame(() => document.getElementById("delete")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  async function deleteAccount(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    say("");
    try {
      await api("/users/me", { method: "DELETE", body: { password: delPw } });
      logout();
      router.replace("/");
    } catch (x) {
      say("", (x as Error).message);
      setBusy(false);
    }
  }

  if (!user) return null;

  return (
    <div className="pad settings">
      <Link href="/profile" className="who me-card">
        <span className="me-photo">
          {user.avatar_url
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={user.avatar_url} alt="" />
            : <AuthorAvatar seed={user.id} name={user.anonymous_name} gender={user.gender} size={52} />}
        </span>
        <span className="grow">
          <strong>{user.anonymous_name || user.username || "You"}</strong>
          <small>View profile</small>
        </span>
        <ChevronRight className="row-chev" size={18} strokeWidth={2} aria-hidden />
      </Link>
      {note ? <div className="ok">{note}</div> : null}
      {err ? <div className="err">{err}</div> : null}

      <MenuList title="Wallet" items={[
        { href: "/coins", Icon: Coins, tone: "gold", title: "Coins & Premium", sub: `${user.coin_balance} coins${user.is_premium ? " · Premium" : ""}` },
        { href: "/dashboard", Icon: Wallet, tone: "gold", title: "Earnings", sub: "Views and earnings" },
        { href: "/lives/earnings", Icon: Radio, tone: "gold", title: "Live earnings", sub: "What your lives made, and payouts" },
        { href: "/referrals", Icon: Gift, tone: "rose", title: "Invite friends", sub: "Earn coins for every friend who joins" },
      ]} />

      <MenuList title="Your posts" items={[
        { href: "/my-posts", Icon: LayoutList, tone: "rose", title: "My posts", sub: "Views, edits and boosts" },
        { href: "/saved", Icon: Bookmark, title: "Saved posts" },
      ]} />

      <MenuList title="More" items={[
        { href: "/market", Icon: ShoppingBag, title: "Market" },
        { href: "/whatsapp", Icon: MessageCircle, title: "Send anonymous WhatsApp" },
        { href: "/ads", Icon: Megaphone, title: "Advertise" },
        user.is_admin && { href: "/admin", Icon: ShieldCheck, title: "Admin" },
      ]} />

      <MenuList title="Privacy and safety" items={[
        { href: "/change-password", Icon: Lock, title: "Email & password" },
        { href: "/location", Icon: MapPin, title: "Feed location", sub: "Lean your feed toward people nearby" },
        { href: "/blocked", Icon: Ban, title: "Blocked people" },
        { href: "/moderation", Icon: Flag, title: "Flagged posts", sub: "See what was reported or hidden" },
      ]} />

      {!user.age_verified ? (
        <form className="form" onSubmit={verifyAge}>
          <label className="check">
            <input type="checkbox" required checked={adult} onChange={(e) => setAdult(e.target.checked)} />
            <span>I&apos;m 18 or older. Show me mature posts.</span>
          </label>
          <button className="btn ghost" disabled={!adult}>Confirm</button>
        </form>
      ) : null}

      {canPush ? (
        <ul className="rows links">
          <li>
            <button type="button" className="row-item" onClick={togglePush} style={{ width: "100%", textAlign: "left" }}>
              <span className="ibox rose"><Bell size={18} strokeWidth={2} aria-hidden /></span>
              <span className="grow"><b>Notifications</b><small>{pushOn ? "On for this browser. Tap to turn off." : "Get told when someone messages, links up or goes live."}</small></span>
              {pushOn ? "On" : "Off"}
            </button>
          </li>
        </ul>
      ) : null}

      <MenuList title="Help" items={[{ href: "/support", Icon: Headphones, title: "Support", sub: "Message us. We reply here." }]} />

      <MenuList title="Legal" items={[
        { href: "/terms", Icon: FileText, title: "Terms of Service" },
        { href: "/privacy", Icon: ShieldEllipsis, title: "Privacy Policy" },
      ]} />

      <h2 className="sec">Account</h2>
      <ul className="rows links">
        <li>
          <button type="button" className="row-item" onClick={() => { logout(); router.replace("/"); }}>
            <span className="ibox"><LogOut size={18} strokeWidth={2} aria-hidden /></span>
            <span className="grow"><b>Sign out</b></span>
          </button>
        </li>
        <li>
          <button type="button" className="row-item danger" onClick={() => (delOpen ? setDelOpen(false) : openDelete())} aria-expanded={delOpen}>
            <span className="ibox red"><Trash2 size={18} strokeWidth={2} aria-hidden /></span>
            <span className="grow"><b>Delete account</b><small>Erase your account and everything in it</small></span>
            <ChevronRight className={`row-chev${delOpen ? " open" : ""}`} size={18} strokeWidth={2} aria-hidden />
          </button>
        </li>
      </ul>
      <div id="delete" />
      {!delOpen ? null : (
        <form className="form danger-box del-form" onSubmit={deleteAccount}>
          <p>This permanently erases your account, your posts and your chats. It can&apos;t be undone.</p>
          <label className="field">{user?.has_password === false ? "Type DELETE to confirm" : "Enter your password to confirm"}
            <input type={user?.has_password === false ? "text" : "password"} required autoComplete={user?.has_password === false ? "off" : "current-password"} value={delPw} onChange={(e) => setDelPw(e.target.value)} />
          </label>
          <div className="row">
            <button className="btn danger" disabled={busy || !delPw}>{busy ? "Deleting…" : "Delete forever"}</button>
            <button type="button" className="btn ghost" onClick={() => { setDelOpen(false); setDelPw(""); }}>Cancel</button>
          </div>
        </form>
      )}
    </div>
  );
}

export default function SettingsPage() {
  return (
    <AppShell title="Me">
      <Inner />
    </AppShell>
  );
}
