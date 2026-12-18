"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth";
import type { Post } from "@/lib/api";
import { TABS, useBadges } from "./BottomNav";
import { LINKS } from "./SiteFooter";
import { Plus } from "./icons";
import { SearchIcon } from "./feedicons";
import { Wordmark } from "./Wordmark";

/** Wide screens: the main menu on the left of the feed (the bottom bar hides there). */
export function SideNav() {
  const path = usePathname() || "/";
  const { user, ready } = useAuth();
  const badges = useBadges(Boolean(user), path);

  return (
    <aside className="fs-nav" aria-label="Menu">
      <Link href="/" className="fs-brand" aria-label="Anonixx home"><Wordmark height={26} /></Link>
      <nav aria-label="Main">
        {TABS.map((t) => {
          if (t === "create") return null;
          const on = t.match(path, "");
          const n = badges[t.href] || 0;
          return (
            <Link key={t.href} href={t.href} className={on ? "on" : ""} aria-label={n ? `${t.label}, ${n} new` : undefined}>
              <t.Icon filled={on} />{t.label}
              {n ? <b className="bn-badge">{n > 99 ? "99+" : n}</b> : null}
            </Link>
          );
        })}
        <Link href="/search"><SearchIcon />Search</Link>
      </nav>
      <Link href={user?.is_admin ? "/admin/post" : "/compose"} className="fs-drop"><Plus />Drop a confession</Link>
      {ready && !user ? (
        <div className="fs-auth">
          <Link href="/login" className="pill ghost">Sign in</Link>
          <Link href="/signup" className="pill">Join</Link>
        </div>
      ) : null}
      <nav className="fs-explore" aria-label="Explore Anonixx">
        {LINKS.map(([href, label]) => <Link key={href} href={href}>{label}</Link>)}
      </nav>
      <p className="fs-legal">
        <Link href="/terms">Terms</Link> · <Link href="/privacy">Privacy</Link> · <Link href="/support">Support</Link> · 18+ only
      </p>
    </aside>
  );
}

const preview = (p: Post) => {
  if (p.sensitivity === "mature") return { text: "An 18+ drop", media: true };
  const text = (p.poll?.question || p.content || "").trim();
  if (text) return { text: text.length > 110 ? `${text.slice(0, 107)}…` : text, media: false };
  const label = p.media_type === "video" ? "A video" : p.media_type === "voice" ? "A voice drop" : "A photo";
  return { text: label, media: true };
};

/** Wide screens: the next few drops on the right of the feed; a tap jumps to one. */
export function UpNext({ next, onPick }: { next: { post: Post; index: number }[]; onPick: (index: number) => void }) {
  const { user, ready } = useAuth();
  return (
    <aside className="fs-side" aria-label="Up next">
      <h2>Up next</h2>
      <div className="fs-list">
        {next.map(({ post, index }) => {
          const v = preview(post);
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
