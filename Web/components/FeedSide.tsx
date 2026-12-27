"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useAuth } from "@/lib/auth";
import type { Post } from "@/lib/api";
import { isAdultDrop } from "@/lib/adultAnswer";
import { TABS, useBadges } from "./BottomNav";
import { LINKS } from "./SiteFooter";
import { Plus } from "./icons";
import { SearchIcon } from "./feedicons";
import { Wordmark } from "./Wordmark";

/** Wide screens: the main menu on the left of the feed (the bottom bar hides there). */
export function SideNav() {
  const path = usePathname() || "/";
  const router = useRouter();
  const { user, ready } = useAuth();
  const badges = useBadges(Boolean(user), path);
  const [q, setQ] = useState("");

  function search(e: FormEvent) {
    e.preventDefault();
    const t = q.trim();
    router.push(t ? `/search?q=${encodeURIComponent(t)}` : "/search");
  }

  return (
    <aside className="fs-nav" aria-label="Menu">
      <Link href="/" className="fs-brand" aria-label="Anonixx home"><Wordmark height={24} /></Link>
      <form className="fs-search" role="search" onSubmit={search}>
        <SearchIcon />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search Anonixx" />
      </form>
      <nav aria-label="Main">
        {TABS.map((t) => {
          if (t === "create") return null;
          const on = t.match(path, "");
          const n = badges[t.href] || 0;
          return (
            <Link key={t.href} href={t.href} className={on ? "on" : ""} title={t.label} aria-label={n ? `${t.label}, ${n} new` : undefined}>
              <t.Icon filled={on} /><span>{t.label}</span>
              {n ? <b className="bn-badge">{n > 99 ? "99+" : n}</b> : null}
            </Link>
          );
        })}
      </nav>
      <Link href={user?.is_admin ? "/admin/post" : "/compose"} className="fs-drop" title="Drop a confession"><Plus /><span>Drop a confession</span></Link>
      {ready && !user ? (
        <div className="fs-auth">
          <Link href="/login" className="pill ghost">Sign in</Link>
          <Link href="/signup" className="pill">Join</Link>
        </div>
      ) : null}
      <footer className="fs-foot">
        <nav aria-label="Explore Anonixx">
          {LINKS.map(([href, label]) => <Link key={href} href={href}>{label}</Link>)}
        </nav>
        <p>
          <Link href="/terms">Terms</Link> · <Link href="/privacy">Privacy</Link> · <Link href="/support">Support</Link> · 18+ only
        </p>
      </footer>
    </aside>
  );
}

const preview = (p: Post, adultLocked: boolean) => {
  if (p.sensitivity === "mature" || (adultLocked && isAdultDrop(p))) return { text: "An 18+ drop", media: true };
  const text = (p.poll?.question || p.content || "").trim();
  if (text) return { text: text.length > 110 ? `${text.slice(0, 107)}…` : text, media: false };
  const label = p.media_type === "video" ? "A video" : p.media_type === "voice" ? "A voice drop" : "A photo";
  return { text: label, media: true };
};

/** Wide screens: the next few drops on the right of the feed; a tap jumps to one. */
export function UpNext({ next, adultLocked, onPick }: { next: { post: Post; index: number }[]; adultLocked: boolean; onPick: (index: number) => void }) {
  const { user, ready } = useAuth();
  return (
    <aside className="fs-side" aria-label="Up next">
      <h2>Up next</h2>
      <div className="fs-list">
        {next.map(({ post, index }) => {
          const v = preview(post, adultLocked);
          return (
            <button key={post.id} type="button" onClick={() => onPick(index)} className="fs-item">
              <span className={v.media ? "fs-media" : "fs-text"}>{v.text}</span>
              <small>{post.is_admin_drop ? "Anonixx" : post.anonymous_name || "Anonymous"} · {post.time_ago}</small>
            </button>
          );
        })}
      </div>
      {ready && !user ? (
        <div className="fs-join">
          <p>Join to comment. They&apos;ll never know it was you.</p>
          <Link href="/signup" className="pill">Join for free</Link>
        </div>
      ) : null}
    </aside>
  );
}
