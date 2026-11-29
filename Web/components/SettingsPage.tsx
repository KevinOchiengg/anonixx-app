"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import AppShell from "./AppShell";
import { disablePush, enablePush, pushEnabled, pushSupported } from "@/lib/push";
import { Ban, Bell, Bookmark, ChevronRight, Coins, Crown, FileText, Flag, Gift, Headphones, Lock, LogOut, MapPin, Megaphone, MessageCircle, ShieldCheck, ShieldEllipsis, ShoppingBag, Sparkles, Trash2, Wallet } from "lucide-react";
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

      <ul className="rows links">
        <li><Link href="/coins" className="row-item"><span className="ibox gold"><Coins size={18} strokeWidth={2} aria-hidden /></span><span className="grow"><b>Coins and subscription</b><small>{user.coin_balance} coins</small></span><ChevronRight className="row-chev" size={18} strokeWidth={2} aria-hidden /></Link></li>
        <li><Link href="/saved" className="row-item"><span className="ibox"><Bookmark size={18} strokeWidth={2} aria-hidden /></span><span className="grow"><b>Saved posts</b></span><ChevronRight className="row-chev" size={18} strokeWidth={2} aria-hidden /></Link></li>
        <li><Link href="/support" className="row-item"><span className="ibox"><Headphones size={18} strokeWidth={2} aria-hidden /></span><span className="grow"><b>Support</b><small>Message us. We reply here.</small></span><ChevronRight className="row-chev" size={18} strokeWidth={2} aria-hidden /></Link></li>
        <li><Link href="/premium" className="row-item"><span className="ibox gold"><Crown size={18} strokeWidth={2} aria-hidden /></span><span className="grow"><b>Premium</b></span><ChevronRight className="row-chev" size={18} strokeWidth={2} aria-hidden /></Link></li>
        <li><Link href="/dashboard" className="row-item"><span className="ibox gold"><Wallet size={18} strokeWidth={2} aria-hidden /></span><span className="grow"><b>Earnings</b></span><ChevronRight className="row-chev" size={18} strokeWidth={2} aria-hidden /></Link></li>
        <li><Link href="/market" className="row-item"><span className="ibox"><ShoppingBag size={18} strokeWidth={2} aria-hidden /></span><span className="grow"><b>Market</b></span><ChevronRight className="row-chev" size={18} strokeWidth={2} aria-hidden /></Link></li>
        <li><Link href="/vibe" className="row-item"><span className="ibox rose"><Sparkles size={18} strokeWidth={2} aria-hidden /></span><span className="grow"><b>Vibe score</b></span><ChevronRight className="row-chev" size={18} strokeWidth={2} aria-hidden /></Link></li>
        <li><Link href="/whatsapp" className="row-item"><span className="ibox"><MessageCircle size={18} strokeWidth={2} aria-hidden /></span><span className="grow"><b>Send anonymous WhatsApp</b></span><ChevronRight className="row-chev" size={18} strokeWidth={2} aria-hidden /></Link></li>
        <li><Link href="/ads" className="row-item"><span className="ibox"><Megaphone size={18} strokeWidth={2} aria-hidden /></span><span className="grow"><b>Advertise</b></span><ChevronRight className="row-chev" size={18} strokeWidth={2} aria-hidden /></Link></li>
        <li><Link href="/referrals" className="row-item"><span className="ibox rose"><Gift size={18} strokeWidth={2} aria-hidden /></span><span className="grow"><b>Invite friends</b><small>Earn coins for every friend who joins</small></span><ChevronRight className="row-chev" size={18} strokeWidth={2} aria-hidden /></Link></li>
        {user.is_admin ? <li><Link href="/admin" className="row-item"><span className="ibox"><ShieldCheck size={18} strokeWidth={2} aria-hidden /></span><span className="grow"><b>Admin</b></span><ChevronRight className="row-chev" size={18} strokeWidth={2} aria-hidden /></Link></li> : null}
      </ul>

      <h2 className="sec">Profile and privacy</h2>
      <ul className="rows links">
        <li><Link href="/change-password" className="row-item"><span className="ibox"><Lock size={18} strokeWidth={2} aria-hidden /></span><span className="grow"><b>Change password</b></span><ChevronRight className="row-chev" size={18} strokeWidth={2} aria-hidden /></Link></li>
        <li><Link href="/location" className="row-item"><span className="ibox"><MapPin size={18} strokeWidth={2} aria-hidden /></span><span className="grow"><b>Feed location</b><small>Lean your feed toward people nearby</small></span><ChevronRight className="row-chev" size={18} strokeWidth={2} aria-hidden /></Link></li>
        <li><Link href="/blocked" className="row-item"><span className="ibox"><Ban size={18} strokeWidth={2} aria-hidden /></span><span className="grow"><b>Blocked people</b></span><ChevronRight className="row-chev" size={18} strokeWidth={2} aria-hidden /></Link></li>
        <li><Link href="/moderation" className="row-item"><span className="ibox"><Flag size={18} strokeWidth={2} aria-hidden /></span><span className="grow"><b>Flagged posts</b><small>See what was reported or hidden</small></span><ChevronRight className="row-chev" size={18} strokeWidth={2} aria-hidden /></Link></li>
      </ul>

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

      <h2 className="sec">Legal</h2>
      <ul className="rows links">
        <li><Link href="/terms" className="row-item"><span className="ibox"><FileText size={18} strokeWidth={2} aria-hidden /></span><span className="grow"><b>Terms of Service</b></span><ChevronRight className="row-chev" size={18} strokeWidth={2} aria-hidden /></Link></li>
        <li><Link href="/privacy" className="row-item"><span className="ibox"><ShieldEllipsis size={18} strokeWidth={2} aria-hidden /></span><span className="grow"><b>Privacy Policy</b></span><ChevronRight className="row-chev" size={18} strokeWidth={2} aria-hidden /></Link></li>
      </ul>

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
