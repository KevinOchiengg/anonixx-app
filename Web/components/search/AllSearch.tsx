"use client";
// Search across every drop (backend search.py): videos, audio, photos, confessions, hookups.
// Tapping a result opens the swipe feed at that drop and carries on through the results.
import { stripMarks } from "@/lib/captionMarks";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AudioLines, Bell, BellRing, Flame, Image as ImageIcon, Play, Search, Type } from "lucide-react";
import { api, compact, type Post } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { hookupTags } from "@/lib/linkup";

type Res = {
  results: Post[]; has_more: boolean; cursor: string | null; query_id: string | null;
  fallback?: boolean; did_you_mean?: string | null; related?: string[];
};
type Tab = { label: string; kind?: string; media?: string };
type Meta = { fallback: boolean; didYouMean: string | null; related: string[] };

const TABS: Tab[] = [
  { label: "Top" },
  { label: "Videos", media: "video" },
  { label: "Photos", media: "photo" },
  { label: "Audio", media: "audio" },
  { label: "Confessions", kind: "confession" },
  { label: "Hookups", kind: "hookup" },
];
const SORTS: [string, string][] = [["", "Relevant"], ["newest", "Newest"], ["views", "Most viewed"], ["likes", "Most liked"]];
const DATES: [string, string][] = [["", "Any time"], ["today", "Today"], ["week", "This week"], ["month", "This month"]];
const LENGTHS: [string, string][] = [["", "Any length"], ["short", "Under 30s"], ["medium", "30s–3 min"], ["long", "Over 3 min"]];
const NO_META: Meta = { fallback: false, didYouMean: null, related: [] };
export const SEARCH_QUEUE_KEY = "anonixx.search.queue";

export default function AllSearch({ query, likeId, onPick, onTrack }: { query: string; likeId: string | null; onPick: (q: string) => void; onTrack: (n: number) => void }) {
  const { user } = useAuth();
  const router = useRouter();
  const [q, setQ] = useState(query.trim());
  const [tab, setTab] = useState(0);
  const [sort, setSort] = useState("");
  const [since, setSince] = useState("");
  const [length, setLength] = useState("");
  const [meta, setMeta] = useState<Meta>(NO_META);
  const [items, setItems] = useState<Post[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [queryId, setQueryId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [popular, setPopular] = useState<string[]>([]);
  const [saved, setSaved] = useState<"" | "busy" | "done" | "error">("");
  const seq = useRef(0);
  const track = useRef(onTrack);
  track.current = onTrack;

  useEffect(() => {
    const t = window.setTimeout(() => setQ(query.trim()), 300);
    return () => window.clearTimeout(t);
  }, [query]);

  useEffect(() => {
    api<{ popular: string[] }>("/search/suggest")
      .then((r) => setPopular(r.popular))
      .catch(() => {});
  }, []);

  const current = TABS[tab];
  const videos = current.media === "video";
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (current.kind) params.set("kind", current.kind);
  if (current.media) params.set("media", current.media);
  if (sort) params.set("sort", sort);
  if (since) params.set("since", since);
  if (videos && length) params.set("length", length);
  const url = likeId ? `/search/similar/${likeId}` : params.toString() ? `/search?${params}` : null;

  useEffect(() => {
    setSaved("");
    if (!url) { setItems([]); setCursor(null); setQueryId(null); setMeta(NO_META); return; }
    const mine = ++seq.current;
    setLoading(true);
    setFailed(false);
    api<Res>(url)
      .then((r) => {
        if (mine !== seq.current) return;
        setItems(r.results);
        setCursor(r.cursor ?? null);
        setQueryId(r.query_id ?? null);
        setMeta({ fallback: Boolean(r.fallback), didYouMean: r.did_you_mean ?? null, related: r.related ?? [] });
        track.current(r.fallback ? 0 : r.results.length);
      })
      .catch(() => { if (mine === seq.current) { setItems([]); setFailed(true); } })
      .finally(() => { if (mine === seq.current) setLoading(false); });
  }, [url]);

  async function more() {
    if (!url || !cursor || loading) return;
    const mine = seq.current;
    setLoading(true);
    try {
      const r = await api<Res>(`${url}&cursor=${encodeURIComponent(cursor)}`);
      if (mine !== seq.current) return;
      setItems((cur) => [...cur, ...r.results]);
      setCursor(r.cursor ?? null);
    } catch { /* keep what's shown */ } finally {
      if (mine === seq.current) setLoading(false);
    }
  }

  function open(post: Post, position: number) {
    if (queryId) api("/search/tap", { body: { query_id: queryId, drop_id: post.id, position, action: "open" } }).catch(() => {});
    try { sessionStorage.setItem(SEARCH_QUEUE_KEY, JSON.stringify({ posts: items, startId: post.id })); } catch { /* storage blocked */ }
    router.push("/search/watch");
  }

  async function save() {
    setSaved("busy");
    try {
      await api("/search/saved", { body: { q, kind: current.kind || null, media: current.media || null, topic: null } });
      setSaved("done");
    } catch { setSaved("error"); }
  }

  const searching = Boolean(q || tab || sort || since);
  const options = (list: [string, string][], value: string, set: (v: string) => void) =>
    list.map(([v, l]) => (
      <button key={l} type="button" className={`facet${value === v ? " on" : ""}`} aria-pressed={value === v} onClick={() => set(v)}>{l}</button>
    ));

  return (
    <>
      {likeId ? (
        <div className="sp-section"><span>More like this</span><Link href="/search">Back to search</Link></div>
      ) : searching ? (
        <>
          <div className="as-tabs" role="tablist" aria-label="Result type">
            {TABS.map((t, i) => (
              <button key={t.label} type="button" role="tab" aria-selected={tab === i} className={`as-tab${tab === i ? " on" : ""}`} onClick={() => setTab(i)}>{t.label}</button>
            ))}
          </div>
          <div className="sp-facets dc-chips as-filters" aria-label="Sort and filter">
            {options(SORTS, sort, setSort)}
            <span className="as-sep" aria-hidden />
            {options(DATES, since, setSince)}
            {videos ? <><span className="as-sep" aria-hidden />{options(LENGTHS, length, setLength)}</> : null}
          </div>
          {meta.didYouMean ? (
            <p className="as-dym">Did you mean <button type="button" onClick={() => onPick(meta.didYouMean!)}>{meta.didYouMean}</button>?</p>
          ) : null}
          {meta.fallback && items.length ? <p className="as-note">No exact matches. Here&apos;s what&apos;s close.</p> : null}
          {meta.related.length ? (
            <div className="sp-facets dc-chips as-related" aria-label="Related searches">
              {meta.related.map((r) => <button key={r} type="button" className="facet" onClick={() => onPick(r)}><Search size={12} strokeWidth={2} aria-hidden />{r}</button>)}
            </div>
          ) : null}
          <div className="as-save">
            {user ? (
              <button type="button" className="pill" disabled={saved === "busy" || saved === "done"} onClick={save}>
                {saved === "done" ? <><BellRing size={15} strokeWidth={2} aria-hidden /> Saved. We&apos;ll tell you when new ones drop.</> : <><Bell size={15} strokeWidth={2} aria-hidden /> Save this search</>}
              </button>
            ) : null}
            {saved === "error" ? <small className="err">Couldn&apos;t save it. Try again.</small> : null}
          </div>
        </>
      ) : (
        <>
          {popular.length ? (
            <>
              <div className="sp-section"><span>Trending searches</span></div>
              <div className="sp-facets dc-chips as-moods">
                {popular.map((p) => <button key={p} type="button" className="facet" onClick={() => onPick(p)}>{p}</button>)}
              </div>
            </>
          ) : null}
        </>
      )}

      <div className="as-grid">
        {items.map((p, i) => <Tile key={p.id} post={p} onOpen={() => open(p, i)} />)}
      </div>
      {loading ? <p className="sp-loading">reading…</p> : null}
      {cursor && !loading ? <button type="button" className="dc-more" onClick={more}>Show more</button> : null}
      {!loading && (searching || likeId) && !items.length ? (
        <div className="dc-empty">
          <b>{failed ? "Couldn't search right now." : "Nothing matches that yet."}</b>
          <p>{failed ? "Check your connection and try again." : "Try another word."}</p>
        </div>
      ) : null}
    </>
  );
}

function Tile({ post, onOpen }: { post: Post; onOpen: () => void }) {
  const cover = post.cover_url || post.card_image_url || post.image_url || (post.images && post.images[0]) || null;
  const audio = Boolean(post.audio_url) && !post.video_url;
  const Badge = post.video_url ? Play : audio ? AudioLines : cover ? ImageIcon : Type;
  return (
    <button type="button" className={`as-tile${cover ? "" : " plain"}`} onClick={onOpen}>
      <span className="as-thumb">
        {cover ? <Image src={cover} alt="" fill sizes="(max-width: 520px) 50vw, 240px" /> : null}
        {!cover ? <span className="as-quote">{audio ? <AudioLines size={34} strokeWidth={2} aria-hidden /> : stripMarks(post.content || "").slice(0, 140)}</span> : null}
        <span className="as-badge" aria-hidden><Badge size={13} strokeWidth={2} /></span>
        {post.kind === "hookup" ? <span className="as-kind"><Flame size={12} strokeWidth={2} aria-hidden /> Hookup</span> : null}
        <span className="as-likes">{compact(post.likes_count || 0)} likes</span>
      </span>
      {post.kind === "hookup" && hookupTags(post.hookup).length ? (
        <span className="as-tags">{hookupTags(post.hookup).slice(0, 3).map((t) => <span key={t}>{t}</span>)}</span>
      ) : null}
      {cover && post.content ? <span className="as-cap">{stripMarks(post.content)}</span> : null}
    </button>
  );
}
