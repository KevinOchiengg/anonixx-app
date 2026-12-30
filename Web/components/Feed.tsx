"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { dropShareUrl, myInviteCode, shareTarget, socialCaption } from "@/lib/shareLink";
import { api, API_URL, getDeviceId, getToken, loadMoreClient, placeHeaders, type FeedAd, type Post } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import Slide from "./Slide";
import { LiveSlide } from "./FeedPromo";
import { isAdultDrop, useAdultAnswer } from "@/lib/adultAnswer";
import { livesApi, type LiveCard } from "@/lib/lives";
import { Close, Lock, MapPin, MenuIcon, SearchIcon, ShieldIcon } from "./feedicons";
import BottomNav from "./BottomNav";
import AdultWelcome from "./AdultWelcome";
import AgeQuestion from "./AgeQuestion";
import { linkedChat } from "@/lib/linkup";
import { useRouter } from "next/navigation";
import { useKnock } from "./KnockPay";
import { Eye, Pointer, SatelliteDish } from "lucide-react";
import AdDrop from "./AdDrop";
import { pickAd } from "@/lib/adPick";
import { Wordmark } from "./Wordmark";
import { SideNav, UpNext } from "./FeedSide";
// Opened on demand, so they stay out of the first download.
const CommentsSheet = dynamic(() => import("./CommentsSheet"));
const AuthorSheet = dynamic(() => import("./AuthorSheet"));
const ReportSheet = dynamic(() => import("./ReportSheet"));
const ShareSheet = dynamic(() => import("./ShareSheet"));
const SocialShare = dynamic(() => import("./SocialShare"));
const SignupForm = dynamic(() => import("./AuthForms").then((m) => m.SignupForm));

type Item =
  | { kind: "post"; post: Post; first: boolean; key?: string }
  | { kind: "promo"; key: string; ad: FeedAd }
  | { kind: "live"; key: string; live: LiveCard }
  | { kind: "status" };

// Guests see the "Heads up" sign-up card once a visit, when they reach this drop.
const JOIN_AT = 9;
const JOIN_SHOWN_KEY = "anonixx.join.shown";
let joinShown = false; // when storage is blocked
const joinWasShown = () => { try { return joinShown || sessionStorage.getItem(JOIN_SHOWN_KEY) === "1"; } catch { return joinShown; } };
const markJoinShown = () => { joinShown = true; try { sessionStorage.setItem(JOIN_SHOWN_KEY, "1"); } catch { /* memory holds it */ } };

type AuthedFeed = {
  posts: (Post & { type?: string })[];
  next_cursor: string | null;
  has_more: boolean;
  session_posts?: number;
  message?: string;
};

const FEED_AD_EVERY = 9;
// A like, save, share, comments or a long look at a drop is a moment of interest: an offer that fits
// it may come right after, once MOMENT_GAP drops have passed since the last ad.
const MOMENT_GAP = 4;
const MOMENT_DWELL_MS = 8000;
const LIVE_EVERY = 5;
const LOCATION_LABELS: Record<string, string> = { country: "Country", county: "Region", sub_county: "Area", estate: "Nearby" };
const LOAD_AHEAD = 4;
// Counts for the drop on screen (and the next two) refresh on arrival and while it stays up.
const STATS_EVERY_MS = 15000;
const STATS_AHEAD = 3;
const TOUCH_GRACE_MS = 5000;   // the viewer's own like/save/comment wins over a refresh this long
type Stats = Pick<Post, "likes_count" | "saves_count" | "thread_count" | "views_count">;
const CACHE_KEY = "anonixx.feed.cache.v1";
// A guest who's been here before gets their own first page (nothing they've seen twice).
const RETURNING_KEY = "anonixx.feed.returning";

type Props = {
  initialPosts: Post[];
  initialCursor: string | null;
  startId?: string;
  /** Load the public feed after the server-rendered posts, in the browser (drop pages). */
  fillAfterStart?: boolean;
  keepQueue?: boolean;   // search results: signing in adds the feed after them instead of replacing them
};

const realPosts = (list: (Post & { type?: string })[]) => list.filter((p) => p.id && p.type !== "divider");

// Out of posts: replay a shuffle of what's loaded (videos, then any media, then all),
// never starting a round with the post that ended the last one.
const REPLAY_MIN = 3;
function replayRound(posts: Post[], lastId: string | undefined): string[] {
  const videos = posts.filter((p) => p.video_url);
  const media = posts.filter((p) => p.video_url || p.media_url || p.images?.length);
  const pool = (videos.length >= REPLAY_MIN ? videos : media.length >= REPLAY_MIN ? media : posts).map((p) => p.id);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  if (pool.length > 1 && pool[0] === lastId) pool.push(pool.shift()!);
  return pool;
}

const BACK_KEY = "anx_feed_back";
const BACK_TTL_MS = 30 * 60 * 1000;
const FILL_IDLE_MAX_MS = 2000; // drop pages: the rest of the feed loads by then even if the page never goes idle

// After signing in from the gate, land back on what they were looking at.
const gateNext = () => (typeof window === "undefined" ? "/" : window.location.pathname + window.location.search);

export default function Feed({ initialPosts, initialCursor, startId, fillAfterStart = false, keepQueue = false }: Props) {
  const { user, ready } = useAuth();
  const router = useRouter();
  const openProfile = async (p: Post) => {
    const chat = user && !p.is_admin_drop ? await linkedChat(p.user_id) : null;
    if (chat) router.push(`/chat/${chat}`);
    else setProfileFor(p);
  };
  const linkUp = (p: Post) => knockIn(p);
  const [posts, setPosts] = useState<Post[]>(initialPosts);
  const [cursor, setCursor] = useState<string | null>(initialCursor);
  const [authed, setAuthed] = useState(false);
  const [sessionPosts, setSessionPosts] = useState(0);
  const [ended, setEnded] = useState(false);
  const [replay, setReplay] = useState<string[]>([]);
  const [active, setActive] = useState(0);
  // Guests: at drop JOIN_AT, once a visit, the "Heads up" card opens over the feed, which stops
  // scrolling until they choose: join (the sign-up screen on top), sign in, or Not now.
  const [joinPrompt, setJoinPrompt] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [muted, setMuted] = useState(true);
  const [gate, setGate] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const { knock: knockIn, ui: knockUi } = useKnock((m) => { setToast(m); window.setTimeout(() => setToast(null), 2400); });
  const [commentsFor, setCommentsFor] = useState<Post | null>(null);
  // From a comment notification (/drop/<id>?comment=<cid>): open the comments on that one, once.
  const [commentFocus, setCommentFocus] = useState<string | null>(null);
  const focusOpened = useRef(false);
  useEffect(() => {
    if (focusOpened.current || !startId) return;
    const cid = new URLSearchParams(window.location.search).get("comment");
    const post = cid ? posts.find((p) => p.id === startId) : null;
    if (!post) return;
    focusOpened.current = true;
    setCommentFocus(cid);
    setCommentsFor(post);
  }, [posts, startId]);
  const [adComments, setAdComments] = useState<FeedAd | null>(null);
  const [profileFor, setProfileFor] = useState<Post | null>(null);
  const [reportFor, setReportFor] = useState<Post | null>(null);
  const [ads, setAds] = useState<FeedAd[]>([]);
  // Only the drop on screen counts, so an offer never lands behind the viewer.
  const [moments, setMoments] = useState<Set<string>>(() => new Set());
  const onScreen = useRef<string | null>(null);
  const interested = useCallback((id: string) => {
    if (id !== onScreen.current) return;
    setMoments((cur) => (cur.has(id) ? cur : new Set(cur).add(id)));
  }, []);
  // Guests answer the 18+ question before an adults-only drop is shown, played or counted.
  const adultAnswer = useAdultAnswer();
  const adultOk = adultAnswer === "yes";
  const adultLocked = !user && !adultOk;
  const [lives, setLives] = useState<LiveCard[]>([]);
  const scroller = useRef<HTMLDivElement>(null);
  const [coach, setCoach] = useState(false);
  const loading = useRef(false);
  const [retry, setRetry] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [first, setFirst] = useState<"idle" | "loading" | "failed">(initialPosts.length ? "idle" : "loading");


  useEffect(() => {
    if (!ready) return;
    livesApi.promoted().then((r) => setLives(r.lives)).catch(() => {});
  }, [ready, user]);

  useEffect(() => {
    if (!ready) return;
    api<{ ads?: FeedAd[] }>(`/ads/active?limit=20&platform=web&adult_ok=${adultOk ? "true" : "false"}`)
      .then((r) => setAds(r.ads || [])).catch(() => {});
  }, [ready, user, adultOk]);

  // The server couldn't hand us any posts (backend slow or down at build time): fetch them here,
  // and fall back to the last feed this browser saw.
  const [firstTry, setFirstTry] = useState(0);
  const authedRef = useRef(false);
  authedRef.current = authed;
  useEffect(() => { if (authed) setFirst("idle"); }, [authed]);
  useEffect(() => {
    if (initialPosts.length) return;
    let live = true;
    setFirst("loading");
    loadMoreClient(null).then((page) => {
      if (!live || authedRef.current) return;
      if (page && page.posts.length) {
        setPosts(page.posts);
        setCursor(page.next_cursor);
        setFirst("idle");
        return;
      }
      let cached: Post[] = [];
      try { cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "{}").posts || []; } catch { /* ignore */ }
      if (cached.length) { setPosts(cached); setFirst("idle"); }
      else setFirst("failed");
    });
    return () => { live = false; };
  }, [initialPosts.length, firstTry]);

  // Back from editing a drop: pick up the same queue instead of starting a new feed.
  const restored = useRef(false);
  useEffect(() => {
    if (!startId) return;
    let snap: { at: number; posts: Post[]; cursor: string | null; sessionPosts: number } | null = null;
    try { snap = JSON.parse(sessionStorage.getItem(BACK_KEY) || "null"); sessionStorage.removeItem(BACK_KEY); } catch { /* ignore */ }
    if (!snap || snap.posts[0]?.id !== startId || Date.now() - snap.at > BACK_TTL_MS) return;
    restored.current = true;
    setPosts((prev) => [prev.find((p) => p.id === startId) || snap!.posts[0], ...snap!.posts.slice(1)]);
    setCursor(snap.cursor);
    setSessionPosts(snap.sessionPosts);
  }, [startId]);

  // Drop pages server-render only their own drop; queue the public feed after it once the page has
  // loaded and gone idle (or on the first touch), so the shared drop gets the network and CPU first.
  const [filling, setFilling] = useState(fillAfterStart);
  useEffect(() => {
    if (!fillAfterStart || restored.current) { setFilling(false); return; }
    let live = true;
    let started = false;
    let idle = 0;
    const events = ["pointerdown", "touchstart", "wheel", "keydown"] as const;
    const fill = () => {
      if (started) return;
      started = true;
      cleanup();
      loadMoreClient(null, startId).then((page) => {
        if (!live) return;
        setFilling(false);
        if (authedRef.current || !page) return;
        setPosts((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...page.posts.filter((p) => !seen.has(p.id))];
        });
        setCursor(page.next_cursor);
      });
    };
    const hasIdle = "requestIdleCallback" in window;
    const whenIdle = () => {
      idle = hasIdle ? window.requestIdleCallback(fill, { timeout: FILL_IDLE_MAX_MS }) : window.setTimeout(fill, FILL_IDLE_MAX_MS);
    };
    const cleanup = () => {
      window.removeEventListener("load", whenIdle);
      events.forEach((e) => window.removeEventListener(e, fill));
      if (hasIdle) window.cancelIdleCallback(idle);
      else window.clearTimeout(idle);
    };
    events.forEach((e) => window.addEventListener(e, fill, { once: true, passive: true }));
    if (document.readyState === "complete") whenIdle();
    else window.addEventListener("load", whenIdle, { once: true });
    return () => { live = false; cleanup(); };
  }, [fillAfterStart, startId]);

  useEffect(() => {
    if (!ready || user || startId || fillAfterStart || !initialPosts.length) return;
    let back = false;
    try { back = localStorage.getItem(RETURNING_KEY) === "1"; } catch { /* ignore */ }
    if (!back) return;
    let live = true;
    loadMoreClient(null).then((page) => {
      if (!live || authedRef.current || !page || !page.posts.length) return;
      setPosts(page.posts);
      setCursor(page.next_cursor);
      setReplay([]);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, user]);

  const topId = posts[0]?.id;
  useEffect(() => {
    if (authed || !topId) return;
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ posts: posts.slice(0, 12) })); } catch { /* ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authed, topId]);

  // Once we know who the viewer is, swap the public feed for their own (likes, saves, mature posts).
  useEffect(() => {
    if (!ready || !user || authed) return;
    let cancelled = false;
    (async () => {
      if (restored.current && startId) {
        const single = await api<{ post: Post }>(`/drops/single/${startId}`).catch(() => null);
        if (cancelled) return;
        if (single) setPosts((prev) => [single.post, ...prev.filter((p) => p.id !== startId)]);
        setAuthed(true);
        return;
      }
      try {
        const [feed, single] = await Promise.all([
          api<AuthedFeed>(`/drops/feed?session_posts=0${startId && !keepQueue ? `&like=${encodeURIComponent(startId)}` : ""}`),
          startId && !keepQueue ? api<{ post: Post }>(`/drops/single/${startId}`).catch(() => null) : Promise.resolve(null),
        ]);
        if (cancelled) return;
        const list = realPosts(feed.posts).filter((p) => p.id !== startId);
        if (keepQueue) {
          setPosts((prev) => {
            const seen = new Set(prev.map((p) => p.id));
            return [...prev, ...list.filter((p) => !seen.has(p.id))];
          });
        } else {
          setPosts(single ? [single.post, ...list] : list);
        }
        setCursor(feed.next_cursor);
        setSessionPosts(feed.session_posts ?? list.length);
        setEnded(feed.message === "session_limit");
        setReplay([]);
        setAuthed(true);
      } catch {
        /* keep the public feed */
      }
    })();
    return () => { cancelled = true; };
  }, [ready, user, authed, startId, keepQueue]);

  // Signing out hands the feed back to the public version.
  useEffect(() => {
    if (ready && !user && authed) {
      setAuthed(false);
      setPosts(initialPosts);
      setCursor(initialCursor);
      setEnded(false);
      setReplay([]);
    }
  }, [ready, user, authed, initialPosts, initialCursor]);

  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    const shown = new Map<string, number>();
    let lIdx = 0;
    let adDue = false;
    let lastAd = 0;
    posts.forEach((post, i) => {
      out.push({ kind: "post", post, first: i === 0 });
      const n = i + 1;
      const next = posts[i + 1];
      if (n - lastAd >= FEED_AD_EVERY) adDue = true;
      const moment = !adDue && moments.has(post.id) && n - lastAd >= MOMENT_GAP;
      // Ads sit between calm posts: never next to mature, hookup or vulnerable ones. Adult offers may
      // follow a mature drop about the same thing, never a vulnerable one. A due ad waits for a fitting gap.
      const pair = [post, next];
      const calm = pair.every((p) => !p || (p.sensitivity !== "mature" && p.kind !== "hookup" && p.category !== "vulnerable"));
      const adultOk = pair.every((p) => !p || p.category !== "vulnerable");
      if (calm && n % LIVE_EVERY === 0 && lives.length > 0 && lIdx < lives.length * 3) {
        const l = lives[lIdx % lives.length];
        lIdx++;
        out.push({ kind: "live", key: `live-${l.id}-${n}`, live: l });
      }
      if (!(adDue || moment) || !adultOk) return;
      const a = pickAd(ads, post.ad_context || [], shown, calm, moment);
      if (a) {
        shown.set(a.id, (shown.get(a.id) || 0) + 1);
        adDue = false;
        lastAd = n;
        out.push({ kind: "promo", key: `ad-${a.id}-${n}`, ad: a });
      }
    });
    if (first !== "idle") out.push({ kind: "status" });
    if (replay.length) {
      const byId = new Map(posts.map((p) => [p.id, p]));
      replay.forEach((id, i) => {
        const post = byId.get(id);
        if (post) out.push({ kind: "post", post, first: false, key: `${id}~r${i}` });
      });
    }
    return out;
  }, [posts, replay, ads, lives, first, user, ready, moments]);

  useEffect(() => {
    if (!ready || user) { setJoinPrompt(false); setJoinOpen(false); return; }
    let seen = 0;
    for (let i = 0; i <= active && i < items.length; i++) if (items[i].kind === "post") seen++;
    if (seen >= JOIN_AT && !joinWasShown()) {
      markJoinShown();
      setJoinPrompt(true);
    }
  }, [active, items, ready, user]);

  // Out of new posts (no next page, or the server's session cap): add another replay round
  // as the viewer nears the end, so the scroll never hits a wall.
  const exhausted = posts.length > 0 && first === "idle" && !loadFailed && !filling && (authed ? ended || !cursor : !cursor);
  useEffect(() => {
    if (!exhausted || active < items.length - LOAD_AHEAD) return;
    setReplay((prev) => [...prev, ...replayRound(posts, prev[prev.length - 1] ?? posts[posts.length - 1]?.id)]);
  }, [exhausted, active, items.length, posts]);

  // How long each drop stays on screen teaches the feed (backend utils/taste.py):
  // a quick skip, a long look, or a full watch.
  const dwell = useRef<{ id: string; at: number } | null>(null);
  const activePost = (() => { const it = items[active]; return it && it.kind === "post" ? it.post : null; })();
  const held = adultLocked && !!activePost && isAdultDrop(activePost);
  const asking = held && ready && adultAnswer === null && !joinOpen;
  const activeId = activePost && !held ? activePost.id : null;
  onScreen.current = activeId;

  useEffect(() => {
    if (!activeId) return;
    const t = window.setTimeout(() => interested(activeId), MOMENT_DWELL_MS);
    return () => window.clearTimeout(t);
  }, [activeId, interested]);
  const backSnap = useRef({ posts, cursor, sessionPosts, activeId });
  backSnap.current = { posts, cursor, sessionPosts, activeId };
  useEffect(() => {
    const save = () => {
      const { posts: list, cursor: c, sessionPosts: n, activeId: id } = backSnap.current;
      const from = id ? list.findIndex((p) => p.id === id) : -1;
      if (from < 0) return;
      try { sessionStorage.setItem(BACK_KEY, JSON.stringify({ at: Date.now(), posts: list.slice(from, from + 60), cursor: c, sessionPosts: n })); } catch { /* ignore */ }
    };
    window.addEventListener("pagehide", save);
    return () => { window.removeEventListener("pagehide", save); save(); };
  }, []);
  useEffect(() => {
    if (!user && activeId) { try { localStorage.setItem(RETURNING_KEY, "1"); } catch { /* ignore */ } }
    const send = (id: string, ms: number) => {
      const v = document.querySelector<HTMLVideoElement>(`[data-post="${id}"] video`);
      const duration = v && Number.isFinite(v.duration) ? v.duration : null;
      if (getToken()) {
        api(`/drops/${id}/watch`, { method: "POST", body: { ms, duration } }).catch(() => {});
      } else {
        fetch(`${API_URL}/drops/${id}/watch`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Device-Id": getDeviceId(), ...placeHeaders() },
          body: JSON.stringify({ ms, duration }),
          keepalive: true,
        }).catch(() => {});
      }
    };
    const cur = dwell.current;
    if (cur && cur.id !== activeId) send(cur.id, Date.now() - cur.at);
    if (!cur || cur.id !== activeId) dwell.current = activeId ? { id: activeId, at: Date.now() } : null;
    // leaving the page counts as moving on
    const away = () => {
      const c = dwell.current;
      if (document.visibilityState === "hidden" && c) { send(c.id, Date.now() - c.at); dwell.current = null; }
      else if (document.visibilityState === "visible" && !dwell.current && activeId) dwell.current = { id: activeId, at: Date.now() };
    };
    document.addEventListener("visibilitychange", away);
    return () => document.removeEventListener("visibilitychange", away);
  }, [activeId, user]);

  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting && e.intersectionRatio >= 0.6) {
            setActive(Number((e.target as HTMLElement).dataset.idx));
          }
        }
      },
      { root, threshold: [0.6] },
    );
    root.querySelectorAll("[data-idx]").forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, [items, adultLocked]);   // slides are swapped for new ones when either changes

  useEffect(() => {
    const it = items[active];
    if (!it) return;
    if (it.kind === "post") window.history.replaceState(null, "", `/drop/${it.post.id}`);
  }, [active, items]);

  useEffect(() => {
    if (!cursor || loading.current || loadFailed || active < items.length - LOAD_AHEAD) return;
    loading.current = true;
    setLoadingMore(true);
    const run = async () => {
      if (authed) {
        const page = await api<AuthedFeed>(
          `/drops/feed?session_posts=${sessionPosts}&cursor=${encodeURIComponent(cursor)}`,
        );
        const fresh = realPosts(page.posts);
        setPosts((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...fresh.filter((p) => !seen.has(p.id))];
        });
        setCursor(page.next_cursor);
        setSessionPosts(page.session_posts ?? sessionPosts + fresh.length);
        if (page.message === "session_limit" || (!page.has_more && !page.next_cursor)) setEnded(true);
      } else {
        const page = await loadMoreClient(cursor);
        if (!page) throw new Error("load");
        setPosts((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...page.posts.filter((p) => !seen.has(p.id))];
        });
        setCursor(page.next_cursor);
      }
    };
    run()
      .then(() => setLoadFailed(false))
      .catch(() => setLoadFailed(true))
      .finally(() => { loading.current = false; setLoadingMore(false); });
  }, [active, cursor, items.length, authed, sessionPosts, retry, loadFailed]);

  // A failed page retries on its own, backing off; the viewer only sees the loading line.
  const backoff = useRef(0);
  useEffect(() => {
    if (!loadFailed) { backoff.current = 0; return; }
    const wait = Math.min(15000, 2000 * 2 ** backoff.current++);
    const t = window.setTimeout(() => { setLoadFailed(false); setRetry((n) => n + 1); }, wait);
    return () => window.clearTimeout(t);
  }, [loadFailed]);
  const waiting = (loadingMore || loadFailed) && posts.length > 0 && active >= items.length - 1;

  const tryAgain = useCallback(() => {
    setLoadFailed(false);
    setRetry((n) => n + 1);
    setFirstTry((n) => n + 1);
  }, []);

  useEffect(() => {
    const back = () => { if (loadFailed || first === "failed") tryAgain(); };
    window.addEventListener("online", back);
    return () => window.removeEventListener("online", back);
  }, [loadFailed, first, tryAgain]);

  const hintReady = items.length > 1;
  useEffect(() => {
    if (!hintReady) return;
    try { if (localStorage.getItem("anonixx.coach.v1")) return; } catch { return; }
    const show = window.setTimeout(() => setCoach(true), 1200);
    return () => window.clearTimeout(show);
  }, [hintReady]);

  useEffect(() => {
    if (!coach || active === 0) return;
    setCoach(false);
    try { localStorage.setItem("anonixx.coach.v1", "1"); } catch { /* ignore */ }
  }, [coach, active]);

  // A guest's first visit: one line saying what Anonixx is, until they close it or swipe on.
  const [welcome, setWelcome] = useState(false);
  useEffect(() => {
    if (!ready || user || startId) { setWelcome(false); return; }
    try { setWelcome(!localStorage.getItem("anonixx.welcome.v1")); } catch { /* private mode */ }
  }, [ready, user, startId]);
  const closeWelcome = useCallback(() => {
    setWelcome(false);
    try { localStorage.setItem("anonixx.welcome.v1", "1"); } catch { /* ignore */ }
  }, []);
  useEffect(() => { if (welcome && active > 0) closeWelcome(); }, [welcome, active, closeWelcome]);

  const upNext = useMemo(() => {
    const out: { post: Post; index: number }[] = [];
    for (let i = active + 1; i < items.length && out.length < 4; i++) {
      const it = items[i];
      if (it.kind === "post") out.push({ post: it.post, index: i });
    }
    return out;
  }, [items, active]);

  const jumpTo = useCallback((index: number) => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: index * el.clientHeight, behavior: "instant" });
  }, []);

  const step = useCallback((dir: 1 | -1) => {
    const el = scroller.current;
    if (!el) return;
    el.classList.add("swiping");
    el.scrollBy({ top: dir * el.clientHeight, behavior: "instant" });
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove("swiping")));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (asking) return;
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      if (e.key === "ArrowDown" || e.key === "PageDown" || e.key === "j") { e.preventDefault(); step(1); }
      else if (e.key === "ArrowUp" || e.key === "PageUp" || e.key === "k") { e.preventDefault(); step(-1); }
      else if (e.key === "m") setMuted((m) => !m);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, asking]);

  // Touch: the slide follows the finger and snaps instantly on release. Native vertical
  // panning is off (feedparity.css); a flick or a 15% drag moves one slide. In-app browsers (Facebook)
  // take over touches the page doesn't claim, so vertical drags are claimed, and one taken anyway still moves.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let tracking = false;
    let axis: "" | "x" | "y" = "";
    let x0 = 0, y0 = 0, dy = 0, top0 = 0, t0 = 0, from = 0;
    const skip = (t: EventTarget | null) =>
      (t as HTMLElement | null)?.closest?.(".confession:not(.clamp), .cc-copy.open, .sheet, textarea, input, select, audio, .vp-scrub");
    const start = (e: TouchEvent) => {
      tracking = e.touches.length === 1 && !skip(e.target);
      if (!tracking) return;
      axis = "";
      x0 = e.touches[0].clientX;
      y0 = e.touches[0].clientY;
      dy = 0;
      top0 = el.scrollTop;
      t0 = performance.now();
      from = Math.round(top0 / el.clientHeight);
    };
    const move = (e: TouchEvent) => {
      if (!tracking) return;
      const dx = e.touches[0].clientX - x0;
      dy = e.touches[0].clientY - y0;
      if (e.cancelable && axis !== "x" && Math.abs(dy) > Math.abs(dx)) e.preventDefault();
      if (!axis) {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        axis = Math.abs(dy) >= Math.abs(dx) ? "y" : "x";
        if (axis === "y") {
          el.style.scrollSnapType = "none"; // let it track the finger freely
          el.classList.add("swiping");
        }
      }
      if (axis === "y") el.scrollTop = top0 - dy;
    };
    const end = (e: TouchEvent) => {
      if (!tracking) return;
      tracking = false;
      if (axis !== "y") return;
      const h = el.clientHeight;
      const v = dy / Math.max(1, performance.now() - t0); // px per ms
      let next = from;
      const enough = e.type === "touchcancel" ? 0 : h * 0.15;
      if (dy < -enough || v < -0.5) next += 1;
      else if (dy > enough || v > 0.5) next -= 1;
      const last = Math.max(0, Math.round(el.scrollHeight / h) - 1);
      el.scrollTo({ top: Math.min(Math.max(0, next), last) * h, behavior: "instant" });
      el.style.scrollSnapType = "";
      el.classList.remove("swiping");
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
    };
  }, []);

  // Mouse wheels and trackpads: one gesture = one slide, like the app's swipe.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let locked = false;
    let steppedAt = 0;
    let idle: number | undefined;
    const onWheel = (e: WheelEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest(".confession:not(.clamp), .cc-copy.open, .sheet, textarea, input, audio")) return;
      if (Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      e.preventDefault();
      window.clearTimeout(idle);
      idle = window.setTimeout(() => { if (Date.now() - steppedAt > 450) locked = false; else idle = window.setTimeout(() => { locked = false; }, 450); }, 140);
      if (locked || Math.abs(e.deltaY) < 8) return;
      locked = true;
      steppedAt = Date.now();
      step(e.deltaY > 0 ? 1 : -1);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => { el.removeEventListener("wheel", onWheel); window.clearTimeout(idle); };
  }, [step]);

  const toastTimer = useRef(0);
  const flash = useCallback((msg: string, ms = 1800) => {
    window.clearTimeout(toastTimer.current);
    setToast(msg);
    toastTimer.current = window.setTimeout(() => setToast(null), ms);
  }, []);

  const touched = useRef<Record<string, number>>({});
  const patch = useCallback((id: string, p: Partial<Post>) => {
    touched.current[id] = Date.now();
    setPosts((prev) => prev.map((x) => (x.id === id ? { ...x, ...p } : x)));
    setCommentsFor((c) => (c && c.id === id ? { ...c, ...p } : c));
  }, []);

  const statsIds = items.slice(active, active + STATS_AHEAD).flatMap((it) => (it.kind === "post" ? [it.post.id] : [])).join(",");
  useEffect(() => {
    if (!statsIds) return;
    let live = true;
    const pull = () => {
      if (document.visibilityState !== "visible") return;
      api<{ stats: Record<string, Stats> }>(`/drops/stats?ids=${statsIds}`)
        .then(({ stats }) => {
          if (!live) return;
          const now = Date.now();
          setPosts((prev) => prev.map((p) => {
            const s = stats[p.id];
            if (!s || now - (touched.current[p.id] || 0) < TOUCH_GRACE_MS) return p;
            const changed = (Object.keys(s) as (keyof Stats)[]).some((k) => (p[k] ?? 0) !== s[k]);
            return changed ? { ...p, ...s } : p;
          }));
        })
        .catch(() => {});
    };
    pull();
    const timer = window.setInterval(pull, STATS_EVERY_MS);
    return () => { live = false; window.clearInterval(timer); };
  }, [statsIds]);

  // Anyone can share any drop, signed in or not.
  const [shareFor, setShareFor] = useState<Post | null>(null);
  const share = useCallback((post: Post) => setShareFor(post), []);
  // Fetched ahead so the WhatsApp button opens straight away (a popup after a wait gets blocked).
  const [invite, setInvite] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    myInviteCode(user?.id).then((c) => { if (live) setInvite(c); });
    return () => { live = false; };
  }, [user?.id]);
  const whatsApp = useCallback((post: Post) => {
    window.open(shareTarget("whatsapp", dropShareUrl(post.id, "whatsapp", invite)), "_blank", "noopener");
    api(`/drops/${post.id}/share`, { method: "POST" }).catch(() => {});
  }, [invite]);

  // Long-press menu: one speed for every video this visit, Clear display, Copy link, Not interested.
  const [speed, setSpeed] = useState(1);
  const [clear, setClear] = useState(false);
  const copyLink = useCallback(async (post: Post) => {
    try {
      await navigator.clipboard.writeText(dropShareUrl(post.id, "copy", await myInviteCode(user?.id)));
      flash("Link copied.");
      api(`/drops/${post.id}/share`, { method: "POST" }).catch(() => {});
    } catch {}
  }, [flash, user]);
  const notInterested = useCallback((post: Post) => {
    setPosts((prev) => prev.filter((x) => x.id !== post.id));
    flash("Got it. Less like this.");
    if (user) api(`/drops/${post.id}/not-interested`, { method: "POST" }).catch(() => {});
  }, [flash, user]);

  const patchAd = useCallback((id: string, p: Partial<FeedAd>) => {
    setAds((cur) => cur.map((a) => (a.id === id ? { ...a, ...p } : a)));
  }, []);

  // Slides are memoised; their callbacks stay the same object and always call the latest code.
  const latest = useRef({ interested, share, whatsApp, patch, linkUp, openProfile, flash, copyLink, notInterested });
  latest.current = { interested, share, whatsApp, patch, linkUp, openProfile, flash, copyLink, notInterested };
  const slideHandlers = useMemo(() => ({
    onToggleMute: () => setMuted((m) => !m),
    onGate: setGate,
    onShare: (p: Post) => { latest.current.interested(p.id); latest.current.share(p); },
    onWhatsApp: (p: Post) => { latest.current.interested(p.id); latest.current.whatsApp(p); },
    onPatch: (id: string, p: Partial<Post>) => { if (p.is_liked || p.is_saved) latest.current.interested(id); latest.current.patch(id, p); },
    onComments: (p: Post) => { latest.current.interested(p.id); setCommentsFor(p); },
    onLinkUp: (p: Post) => latest.current.linkUp(p),
    onProfile: (p: Post) => { latest.current.openProfile(p); },
    onReport: setReportFor,
    onToast: (msg: string) => latest.current.flash(msg),
    onSpeed: setSpeed,
    onClear: () => setClear(true),
    onCopyLink: (p: Post) => latest.current.copyLink(p),
    onNotInterested: (p: Post) => latest.current.notInterested(p),
  }), []);

  const commentsId = commentsFor?.id;
  const onCount = useCallback((n: number) => {
    if (commentsId) patch(commentsId, { thread_count: n });
  }, [commentsId, patch]);

  return (
    <div className="stage feed-stage">
      <SideNav />
      <div className="phone hasnav">
        <header className="topbar">
          <Link href="/" className="wordmark" aria-label="Anonixx home"><Wordmark height={22} /></Link>
          <span className="topbar-actions">
            {user && user.feed_location_scope && user.feed_location_scope !== "off" ? (
              <Link href="/location" className="loc-pill"><MapPin />{LOCATION_LABELS[user.feed_location_scope] || "Nearby"}</Link>
            ) : null}
            {!user ? (
              <>
                <Link href="/login" className="pill ghost tb-auth">Sign in</Link>
                <Link href="/signup" className="pill tb-auth">Join</Link>
              </>
            ) : null}
            {user?.is_admin ? <Link href="/admin" className="hbtn admin" aria-label="Admin dashboard" title="Admin dashboard"><ShieldIcon /></Link> : null}
            <Link href="/search" className="hbtn tb-search" aria-label="Search"><SearchIcon /></Link>
            {user ? <Link href="/settings" className="hbtn" aria-label="Menu"><MenuIcon /></Link> : null}
          </span>
        </header>

        {welcome ? (
          <div className="welcome-line" role="note">
            <Lock />
            <span>Anonymous confessions. No names, no faces.</span>
            <button type="button" onClick={closeWelcome} aria-label="Close"><Close /></button>
          </div>
        ) : null}

        <div className={`scroller${joinOpen || joinPrompt ? " locked" : ""}`} ref={scroller}>
          {items.map((it, i) => {
            if (it.kind === "promo") {
              return (
                <AdDrop
                  key={it.key} ad={it.ad} index={i} isActive={i === active}
                  muted={muted} onToggleMute={() => setMuted((m) => !m)}
                  onHide={(id) => setAds((cur) => cur.filter((a) => a.id !== id))}
                  onComments={setAdComments} onPatch={patchAd} onToast={flash}
                />
              );
            }
            if (it.kind === "live") return <LiveSlide key={it.key} live={it.live} index={i} />;
            if (it.kind === "status") {
              const bad = first === "failed";
              return (
                <section key="status" className="slide limit-slide net-slide" data-idx={i}>
                  {bad ? (
                    <>
                      <span className="limit-moon" aria-hidden><SatelliteDish strokeWidth={1.5} /></span>
                      <h2>Can&apos;t reach Anonixx.</h2>
                      <p>Check your connection.</p>
                      <button className="pill" onClick={tryAgain}>Try again</button>
                    </>
                  ) : (
                    <span className="vp-buffer" role="status" aria-label="Loading" />
                  )}
                </section>
              );
            }
            if (adultLocked && isAdultDrop(it.post)) {
              return <section key={it.key ?? it.post.id} className="slide" data-idx={i} aria-label="Adults only" />;
            }
            return (
              <Slide
                key={it.key ?? it.post.id}
                post={it.post}
                index={i}
                active={active === i}
                near={Math.abs(active - i) <= 1}
                muted={muted}
                headline={it.first && Boolean(startId)}
                speed={speed}
                clear={clear}
                {...slideHandlers}
              />
            );
          })}
        </div>

        {waiting ? <span className="vp-buffer feed-wait" role="status" aria-label="Loading" /> : null}
        {coach ? (
          <div className="swipe-hint" role="status">
            <span className="sh-track"><i /><Pointer /></span>
            <span>Swipe up for more drops</span>
          </div>
        ) : null}
        <BottomNav />
        <AdultWelcome
          open={joinPrompt && !asking}
          next={gateNext()}
          onJoin={() => { setJoinPrompt(false); setJoinOpen(true); }}
          onClose={() => setJoinPrompt(false)}
        />

        {asking ? <AgeQuestion first={active === 0} /> : null}

        {joinOpen ? (
          <div className="join-overlay" role="dialog" aria-modal aria-label="Join Anonixx">
            <button type="button" className="join-later" onClick={() => setJoinOpen(false)}>Not now</button>
            <SignupForm embedded />
          </div>
        ) : null}

        {gate ? (
          <div className="sheet-back" onClick={() => setGate(null)}>
            <div className="sheet gate-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={gate}>
              <span className="sheet-handle" aria-hidden />
              <span className="gate-icon" aria-hidden><Lock /></span>
              <h3>{gate}</h3>
              <p>Free. Always anonymous.</p>
              <Link href={`/signup?next=${encodeURIComponent(gateNext())}`} className="pill">Join for free</Link>
              <Link href={`/login?next=${encodeURIComponent(gateNext())}`} className="pill ghost">Sign in</Link>
              <button type="button" className="gate-later" onClick={() => setGate(null)}>Not now</button>
            </div>
          </div>
        ) : null}

        {commentsFor ? (
          <CommentsSheet
            postId={commentsFor.id}
            isOwner={Boolean(commentsFor.is_own_post)}
            onClose={() => { setCommentsFor(null); setCommentFocus(null); }}
            focusId={commentFocus}
            onCount={onCount}
            onNeedAuth={() => { setCommentsFor(null); setGate("Sign in to comment"); }}
          />
        ) : null}
        {adComments?.thread_id ? (
          <CommentsSheet
            postId={adComments.thread_id}
            returnTo={gateNext()}
            onClose={() => setAdComments(null)}
            onCount={(n) => patchAd(adComments.id, { comments_count: n })}
            onNeedAuth={() => { setAdComments(null); setGate("Sign in to comment"); }}
          />
        ) : null}
        {profileFor ? <AuthorSheet who={{ ...profileFor, gender: profileFor.author_gender }} onClose={() => setProfileFor(null)} onLinkUp={() => knockIn(profileFor)} /> : null}
        {knockUi}
        {shareFor && user?.is_super_admin ? (
          <SocialShare post={shareFor} uid={user.id} onClose={() => setShareFor(null)} onCopied={() => flash("Link copied.")} />
        ) : shareFor ? (
          <ShareSheet dropId={shareFor.id} uid={user?.id} video={shareFor.media_type === "voice" && !!shareFor.audio_url} caption={socialCaption(shareFor)} onClose={() => setShareFor(null)} onCopied={(note) => flash(note || "Link copied.")} />
        ) : null}
        {reportFor ? (
          <ReportSheet
            post={reportFor}
            onClose={() => setReportFor(null)}
            onBlocked={(p) => setPosts((prev) => prev.filter((x) => !p.user_id || x.user_id !== p.user_id))}
            onDone={(m) => { setReportFor(null); flash(m); }}
          />
        ) : null}

        {clear ? <button type="button" className="clear-exit" onClick={() => setClear(false)}><Eye size={15} strokeWidth={2} aria-hidden />Show display</button> : null}
        {toast ? <div className="toast">{toast}</div> : null}
      </div>

      <UpNext next={upNext} adultLocked={adultLocked} onPick={jumpTo} />

      <div className="nav-arrows" aria-hidden>
        <button onClick={() => step(-1)}>↑</button>
        <button onClick={() => step(1)}>↓</button>
      </div>
    </div>
  );
}
