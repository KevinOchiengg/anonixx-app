"use client";
import Link from "next/link";
import { ExternalLink, Facebook, Instagram } from "lucide-react";
import { usePaged } from "@/components/admin/bits";
import { useKept } from "@/lib/pageMemory";
import { ago } from "./shared";

type Post = {
  id: string; platform: "facebook" | "instagram"; drop_id: string; url: string | null; caption: string; picture: string | null;
  posted_at: string; views: number | null; likes: number | null; watched: number | null; visits: number | null; error: string | null;
};
type Side = { posts: number; views: number | null; visits: number | null };
export type Social = {
  posts: Post[];
  totals: { posts: number; counted: number; views: number | null; watched: number | null; visits: number; bio_visits: number };
  comparison: { link: Side; no_link: Side; waiting: number; next_at: string | null };
  problem: string | null; read_at: string | null;
};

const NAMES = { facebook: "Facebook", instagram: "Instagram" };
const SORTS = { newest: "Newest", views: "Most views", visits: "Most visits" };
type Sort = keyof typeof SORTS;
const ENOUGH = 10;   // finished posts on each side before the averages mean much

const num = (n: number | null) => (n === null ? "–" : n.toLocaleString());
const sec = (n: number | null) => (n === null ? "–" : `${n} s`);
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** How our Facebook and Instagram posts do: views and watch time from Meta, visits from our own tracking. */
export function OurPosts({ d }: { d: Social }) {
  const t = d.totals;
  const rate = t.views ? Math.round((10_000 * t.visits) / t.views) / 10 : null;
  const unread = d.posts.filter((p) => p.error && p.views === null).length;
  const kpis = [
    { label: "Views", value: num(t.views), sub: t.counted < t.posts ? `${t.counted} of ${t.posts} posts counted` : plural(t.posts, "post"), color: "#3B82F6" },
    { label: "Watched", value: sec(t.watched), sub: "average for each view", color: "#34d399" },
    { label: "Visits", value: num(t.visits), sub: "from these posts and Instagram's bio", color: "#FF634A" },
    { label: "Visits per 1,000 views", value: num(rate), sub: "how well views turn into visits", color: "#F59E0B" },
  ];
  return (
    <>
      {d.problem ? <p className="err">Meta stopped answering: {d.problem}. The numbers below are from the last time it did.</p> : null}
      <div className="adm-kpis">
        {kpis.map((k) => (
          <div key={k.label} className="adm-kpi" style={{ "--k": k.color } as React.CSSProperties}>
            <span className="v">{k.value}</span>
            <span className="l">{k.label}</span>
            <span className="s">{k.sub}</span>
          </div>
        ))}
      </div>
      <LinkTest c={d.comparison} />
      <PostList posts={d.posts} />
      <p className="muted small">
        Instagram captions can&apos;t be tapped, so its visits come through the bio: {t.bio_visits} in this time. Meta&apos;s numbers can be up to 2 days late
        {d.read_at ? `; last checked ${ago(d.read_at)}` : ""}.{unread ? ` Meta gave no numbers for ${plural(unread, "post")}; it may have been removed.` : ""}
      </p>
    </>
  );
}

function verdict({ link, no_link, waiting, next_at }: Social["comparison"]): string {
  if (link.posts < ENOUGH || no_link.posts < ENOUGH) {
    const next = next_at && !no_link.posts ? ` The first is ready on ${new Date(next_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}.` : "";
    return `Too early to call.${waiting ? ` ${plural(waiting, "new post")} still in the first 7 days.` : ""}${next}`;
  }
  if (!link.views || no_link.views === null) return "Not enough views to compare.";
  const change = Math.round((100 * (no_link.views - link.views)) / link.views);
  if (Math.abs(change) < 10) return "About the same views with and without the link.";
  return `Posts without the link get ${Math.abs(change)}% ${change > 0 ? "more" : "fewer"} views.`;
}

function LinkTest({ c }: { c: Social["comparison"] }) {
  const sides: [string, Side][] = [["Link in caption", c.link], ["No link", c.no_link]];
  return (
    <div className="adm-panel adm-linktest w4">
      <h3>Did removing the link help?</h3>
      <div className="adm-versus">
        {sides.map(([name, s]) => (
          <div key={name}>
            <h4>{name}</h4>
            <p>Views a post <b>{num(s.views === null ? null : Math.round(s.views))}</b></p>
            <p>Visits a post <b>{num(s.visits)}</b></p>
            <p>Posts <b>{s.posts}</b></p>
          </div>
        ))}
      </div>
      <p className="small"><b>{verdict(c)}</b></p>
      <p className="muted small">Each post is counted for its first 7 days. Visits are Facebook only. The older posts also looked different and some had hashtags, so this is a hint, not proof.</p>
    </div>
  );
}

function PostList({ posts }: { posts: Post[] }) {
  const [sort, setSort] = useKept<Sort>("posts-sort", "newest");
  const sorted = sort === "newest" ? posts : [...posts].sort((a, b) => (b[sort] ?? -1) - (a[sort] ?? -1));
  const pg = usePaged(sorted, { text: (p) => `${p.caption} ${NAMES[p.platform]}` });
  return (
    <div className="adm-panel w8">
      <div className="adm-panel-head">
        <h3>Posts</h3>
        <div className="adm-seg-sm">
          {(Object.keys(SORTS) as Sort[]).map((s) => (
            <button key={s} type="button" className={sort === s ? "on" : ""} onClick={() => setSort(s)}>{SORTS[s]}</button>
          ))}
        </div>
      </div>
      {posts.length ? <><ul className="adm-posts">{pg.rows.map((p) => <PostRow key={p.id} p={p} />)}</ul>{pg.tools}</>
        : <p className="adm-empty">Nothing went out to Facebook or Instagram in this time.</p>}
    </div>
  );
}

function PostRow({ p }: { p: Post }) {
  const stats: [string, string][] = [["views", num(p.views)], ["watched", sec(p.watched)], ["likes", num(p.likes)]];
  return (
    <li>
      <span className="pic">
        {p.picture ? <img src={p.picture} alt="" loading="lazy" /> : null}
        <i className={p.platform}>{p.platform === "facebook" ? <Facebook aria-hidden /> : <Instagram aria-hidden />}</i>
      </span>
      <div className="what">
        <Link href={`/drop/${p.drop_id}`}>{p.caption || "No caption"}</Link>
        <small>
          {NAMES[p.platform]} · {ago(p.posted_at)}
          {p.url ? <a href={p.url} target="_blank" rel="noopener noreferrer" className="adm-open" aria-label={`Open on ${NAMES[p.platform]}`} title={`Open on ${NAMES[p.platform]}`}><ExternalLink size={13} strokeWidth={2} aria-hidden /></a> : null}
        </small>
      </div>
      {stats.map(([label, value]) => <div key={label} className="n"><b>{value}</b><small>{label}</small></div>)}
      <div className="n visits">{p.platform === "instagram" ? <><b>Bio</b><small>link</small></> : <><b>{num(p.visits)}</b><small>visits</small></>}</div>
    </li>
  );
}
