"use client";
import Link from "next/link";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { splitHook } from "@/lib/captionHook";
import { appendSegs, hasMarks, Marks, parseMarks, plainOf, sliceSegs } from "@/lib/captionMarks";
import { api, API_URL, compact, getDeviceId, getToken, type Poll, type Post } from "@/lib/api";
import PollView from "./PollView";
import { useAuth } from "@/lib/auth";
import { useRouter } from "next/navigation";
import AuthorAvatar from "./AuthorAvatar";
import { hookupTags, timeLeft } from "@/lib/linkup";
import { allowMature, useMatureOk } from "@/lib/matureConsent";
import VideoPlayer, { TAP_GAP } from "./VideoPlayer";
import FitImage from "./FitImage";
import { Bookmark, Comment, Heart, Share } from "./icons";
import { Link2, SoundOff, WhatsAppIcon } from "./feedicons";
import { QUICK_WHATSAPP } from "@/lib/shareLink";
import AudioStage from "./AudioStage";
import AmbientSound from "./AmbientSound";
import Sheet from "./Sheet";
import { DROP_FONTS_HREF, dropFontStyle } from "@/lib/dropFonts";
import ConfessionCard from "./ConfessionCard";
import { CATEGORIES, categoryOf } from "@/lib/confession";
import { Activity as LActivity, Bookmark as LBookmark, Check, Sparkles, EyeOff, Flag as LFlag, Gauge, Heart as HeartFill, Link2 as LLink2, Lock, Maximize, Pencil, Share2 } from "lucide-react";
import KnockLabel from "./KnockLabel";
import { loadKnocked, useKnocked } from "@/lib/knocked";
import { askConfirm } from "@/lib/confirm";
import { useLiveCount } from "@/lib/liveCount";

type Props = {
  post: Post;
  index: number;
  active: boolean;
  near: boolean;
  muted: boolean;
  headline?: boolean;
  onToggleMute: () => void;
  onGate: (message: string) => void;
  onShare: (post: Post) => void;
  onWhatsApp: (post: Post) => void;
  onPatch: (id: string, patch: Partial<Post>) => void;
  onComments: (post: Post) => void;
  onLinkUp: (post: Post) => void;
  onProfile: (post: Post) => void;
  onReport: (post: Post) => void;
  onToast: (msg: string, ms?: number) => void;
  speed: number;
  onSpeed: (v: number) => void;
  clear: boolean;
  onClear: () => void;
  onCopyLink: (post: Post) => void;
  onNotInterested: (post: Post) => void;
};

const SPEEDS = [0.5, 1, 1.5, 2];

// Lines a cut caption shows in all, the headline included; the last ends in "… more".
const CAPTION_LINES = 2;

// Cuts text to `len` characters, ending on a whole word when one is close and
// dropping trailing punctuation (an "…" follows).
function wordCut(text: string, len: number) {
  let cut = len;
  const space = text.lastIndexOf(" ", len);
  if (space > len - 14 && space > 0) cut = space;
  return text.slice(0, cut).trimEnd().replace(/[\s.,;:!?-]+$/, "");
}

function hash(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h;
}



const LONG_PRESS_MS = 450;
const LONG_PRESS_SLOP = 10;

const GUEST_PREVIEW_SECONDS = 9;

/** Super admin: people online now; opens Visitors on the Live tab. */
function LiveNow() {
  const router = useRouter();
  const n = useLiveCount(true);
  return (
    <button onClick={() => router.push("/admin/visitors?tab=live")} aria-label={`${n} online now`} title={`${n} online now`} className={`r-act r-live${n ? "" : " none"}`}>
      <LActivity aria-hidden />{compact(n)}
    </button>
  );
}

// "Send this to someone" after a rewatch: at most once every few minutes, a few times a visit.
const NUDGE_GAP_MS = 3 * 60_000;
const NUDGE_MAX = 3;
const NUDGE_SHOW_MS = 6000;
const nudges = { at: 0, n: 0 };
const VOTE_UNDO_MS = 5000;

type PollResult = {
  voted_option: number | null;
  total_votes: number;
  options: { text: string; votes: number; percent: number }[];
  by_gender: NonNullable<Poll["by_gender"]>;
};

function Slide({
  post, index, active, near, muted, headline,
  onToggleMute, onGate, onShare, onWhatsApp, onPatch, onComments, onLinkUp, onProfile, onReport, onToast,
  speed, onSpeed, clear, onClear, onCopyLink, onNotInterested,
}: Props) {
  const { user } = useAuth();
  const router = useRouter();
  const [page, setPage] = useState(0);
  // One tap opens every mature post on this device; verified adults never see the veil.
  const matureOk = useMatureOk();
  const [expanded, setExpanded] = useState(false);
  const [fullText, setFullText] = useState(false);
  const [burst, setBurst] = useState<{ id: number; x: number; y: number; rot: number } | null>(null);
  const viewed = useRef(false);
  const lastTap = useRef(0);
  // Long-press opens the post's menu; on a video, holding either edge plays 2x until you let go.
  // There's no ⋯ button: fewer icons on the rail.
  const [menu, setMenu] = useState(false);
  const [held, setHeld] = useState(false);
  const [nudge, setNudge] = useState(false);
  const nudgeShare = useCallback(() => {
    const now = Date.now();
    if (!QUICK_WHATSAPP || nudges.n >= NUDGE_MAX || now - nudges.at < NUDGE_GAP_MS) return;
    nudges.at = now;
    nudges.n += 1;
    setNudge(true);
  }, []);
  useEffect(() => {
    if (!nudge) return;
    const t = window.setTimeout(() => setNudge(false), NUDGE_SHOW_MS);
    return () => window.clearTimeout(t);
  }, [nudge]);
  useEffect(() => { if (!active) setNudge(false); }, [active]);
  const press = useRef<{ timer: number; x: number; y: number } | null>(null);
  const pressed = useRef(false);

  // Ticked "Mature" by the poster: veiled for everyone until tapped, post by post.
  const [revealed, setRevealed] = useState(false);
  // Hookups are never veiled as mature or disturbing.
  const mature = post.kind === "hookup" ? false : post.blur ? !revealed : post.sensitivity === "mature" && !matureOk && !user?.age_verified;

  useEffect(() => {
    if (!active || viewed.current || mature) return;
    viewed.current = true;
    const headers: Record<string, string> = {};
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    const device = getDeviceId();
    if (device) headers["X-Device-Id"] = device;
    fetch(`${API_URL}/drops/${post.id}/view`, { method: "POST", headers }).catch(() => {});
  }, [active, mature, post.id]);

  const slides = post.images && post.images.length > 1 ? post.images : null;
  // Photo slideshows (studio): turn the page on their own while on screen; a swipe takes over.
  const carouselRef = useRef<HTMLDivElement>(null);
  const [handTurned, setHandTurned] = useState(false);
  useEffect(() => { if (!active) setHandTurned(false); }, [active]);
  useEffect(() => {
    const el = carouselRef.current;
    if (!slides || !post.images_auto || !active || mature || handTurned || !el) return;
    const t = window.setInterval(() => {
      const next = (Math.round(el.scrollLeft / el.clientWidth) + 1) % slides.length;
      el.scrollTo({ left: next * el.clientWidth, behavior: next ? "smooth" : "auto" });
    }, post.images_auto * 1000);
    return () => window.clearInterval(t);
  }, [slides, post.images_auto, active, mature, handTurned]);
  const videoSrc = post.video_url;
  // Paid drop: the preview stops at preview_seconds and the lock shows until it's unlocked.
  const pw = post.paywall;
  const [fullUrl, setFullUrl] = useState<string | null>(null);
  const locked = !!pw && !pw.unlocked && !fullUrl;
  const [previewDone, setPreviewDone] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  useEffect(() => { if (!active) setPreviewDone(false); }, [active]);

  // Guest preview (admin video drops): a guest watches GUEST_PREVIEW_SECONDS, then signs up to go on.
  const guestGate = !user && !!post.guest_preview && !!videoSrc && !pw;
  const [gateDone, setGateDone] = useState(false);
  const gateAt = (post.video_edit?.start || 0) + GUEST_PREVIEW_SECONDS;   // 9s into the trimmed clip
  useEffect(() => { if (!active) setGateDone(false); }, [active]);
  // Back from signing up mid-video: carry on from where the preview stopped.
  const [resumeAt, setResumeAt] = useState<number | undefined>(undefined);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const t = Number(q.get("t"));
    if (t > 0 && window.location.pathname === `/drop/${post.id}`) setResumeAt(t);
  }, [post.id]);
  // Already unlocked: fetch the full video's link (free) once it's close to the screen.
  useEffect(() => {
    if (!pw?.unlocked || fullUrl || !near) return;
    let gone = false;
    api<{ video_url: string }>(`/drops/${post.id}/unlock`, { method: "POST" })
      .then((r) => { if (!gone) setFullUrl(r.video_url); })
      .catch(() => {});
    return () => { gone = true; };
  }, [pw?.unlocked, fullUrl, near, post.id]);

  async function unlock() {
    if (!pw || unlocking) return;
    if (!user) return onGate("Sign up to unlock");
    if (!(await askConfirm({ title: `Unlock for ${pw.price} coins?`, message: "Yours to rewatch any time.", confirmLabel: "Unlock", icon: "coins" }))) return;
    setUnlocking(true);
    try {
      const r = await api<{ video_url: string }>(`/drops/${post.id}/unlock`, { method: "POST" });
      setFullUrl(r.video_url);
      setPreviewDone(false);
      onPatch(post.id, { paywall: { ...pw, unlocked: true } });
    } catch (e) {
      if ((e as { status?: number }).status === 402) {
        if (await askConfirm({ title: "Not enough coins", message: `You need ${pw.price} coins to unlock this.`, confirmLabel: "Top up", icon: "coins" })) router.push("/coins");
      } else {
        onToast((e as Error).message);
      }
    } finally {
      setUnlocking(false);
    }
  }
  const audioSrc = post.audio_url;
  const singleImage = !slides && !videoSrc && post.media_type === "image" ? post.media_url : post.image_url;
  // An audio drop with nothing to look at plays full screen like a video.
  const audioOnly = Boolean(audioSrc) && !slides && !videoSrc && !singleImage;
  const hasMedia = Boolean(slides || videoSrc || singleImage) || audioOnly;

  const Text = headline ? "h1" : "p";
  const textSlide = !hasMedia && !audioSrc;
  // Text-only confessions (not polls) get the confession card: category, headline, facts, one action.
  const card = textSlide && !post.poll;
  const category = categoryOf(post);
  // The drop's track: picked by the poster, or matched to its words when it was posted.
  const chosen = post.sound && !audioSrc && !mature ? post.sound : null;
  const ambient = chosen;
  const muteClip = Boolean(chosen?.mute_original);
  // Caption: a serif hook and body, two lines in all, the last ending in "… more".
  // What fits is measured from a hidden copy before paint.
  const textRef = useRef<HTMLElement>(null);
  const measureRef = useRef<HTMLParagraphElement>(null);
  // Admin captions with *bold* / _italic_ use exactly that formatting instead of the automatic hook.
  const segs = useMemo(() => (post.is_admin_drop && hasMarks(post.content) ? parseMarks(post.content) : null), [post.is_admin_drop, post.content]);
  const parts = useMemo(() => (hasMedia && !segs ? splitHook(post.content) : null), [hasMedia, post.content, segs]);
  type Cut = { hook: string; rest: string };
  const hookClass = parts?.inline ? "cap-hook inline" : "cap-hook";
  const [short, setShort] = useState<Cut | null | undefined>(undefined);  // undefined = not measured yet, null = fits
  const fitCaption = useCallback(() => {
    const el = textRef.current;
    const m = measureRef.current;
    if (!hasMedia || !el || !m) return;
    const width = el.getBoundingClientRect().width;
    if (!width) return;
    m.style.width = `${width}px`;
    const hook = parts?.hook ?? "";
    const rest = parts ? parts.rest : segs ? plainOf(segs) : post.content;
    // mirrors the visible markup: hook span, then body text, then the "… more" suffix
    const draw = (h: string, r: string, cut: boolean) => {
      m.replaceChildren();
      if (h) {
        const span = document.createElement("span");
        span.className = hookClass;
        span.textContent = cut && !r ? `${h}…` : parts?.inline && r ? `${h} ` : h;
        m.append(span);
      }
      if (segs) {
        appendSegs(m, sliceSegs(segs, r.length));
        m.append(document.createTextNode(cut ? (r ? "… " : " ") : ""));
      } else {
        m.append(document.createTextNode(cut ? (r ? `${r}… ` : " ") : r));
      }
      if (cut) {
        // measure the visible "more" too
        const more = document.createElement("span");
        more.className = "more-inline";
        more.textContent = "more";
        m.append(more);
      }
      return m.offsetHeight;
    };
    const bodyLH = parseFloat(getComputedStyle(m).lineHeight);
    let hookH = 0;
    let hookLines = 0;
    if (hook) {
      draw(hook, "", false);
      const hl = parseFloat(getComputedStyle(m.firstChild as Element).lineHeight);
      hookH = Math.min(m.offsetHeight, hl * 2 + 4);   // a hook gets at most two of its lines
      hookLines = Math.min(2, Math.max(1, Math.round(m.offsetHeight / hl)));
    }
    const max = hookH + bodyLH * (CAPTION_LINES - hookLines) + 1;
    if (draw(hook, rest, false) <= max) return setShort(null);
    const fitLen = (text: string, test: (t: string) => boolean) => {
      let lo = 0;
      let hi = text.length;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (test(text.slice(0, mid).trimEnd())) lo = mid;
        else hi = mid - 1;
      }
      return wordCut(text, lo);
    };
    if (draw(hook, rest.slice(0, 1), true) <= max) {
      setShort({ hook, rest: fitLen(rest, (r) => draw(hook, r, true) <= max) });
    } else {
      // the hook alone is too long: cut the hook itself
      setShort({ hook: fitLen(hook, (h) => draw(h, "", true) <= max), rest: "" });
    }
  }, [hasMedia, post.content, parts, segs, hookClass]);
  useLayoutEffect(() => {
    fitCaption();
    const el = textRef.current;
    if (!el || !hasMedia) return;
    let lastWidth = el.getBoundingClientRect().width;
    const ro = new ResizeObserver(() => {
      const w = el.getBoundingClientRect().width;
      if (Math.abs(w - lastWidth) > 1) { lastWidth = w; fitCaption(); }
    });
    ro.observe(el);
    // The serif can finish loading after the first measure (fonts.ready may already have
    // resolved when this runs), so refit whenever any font finishes loading.
    const fonts = document.fonts;
    const refit = () => fitCaption();
    fonts?.addEventListener?.("loadingdone", refit);
    fonts?.ready.then(refit).catch(() => {});
    return () => { ro.disconnect(); fonts?.removeEventListener?.("loadingdone", refit); };
  }, [fitCaption, hasMedia]);
  const mediaLong = hasMedia && !!short;
  const toggleCaption = (e?: React.MouseEvent) => { e?.stopPropagation(); setExpanded((v) => !v); };

  // Text-only posts: "Read full confession" shows when the clamped text is actually cut.
  const [cut, setCut] = useState(false);
  useEffect(() => {
    const el = textRef.current;
    if (!el || hasMedia) return;
    const check = () => setCut(el.scrollHeight > el.clientHeight + 2);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [post.content, hasMedia]);
  const longText = !hasMedia && cut;

  async function like() {
    if (!user) return onGate("Sign in to like");
    const was = Boolean(post.is_liked);
    onPatch(post.id, { is_liked: !was, likes_count: Math.max(0, post.likes_count + (was ? -1 : 1)) });
    try {
      await api(`/drops/${post.id}/like`, { method: was ? "DELETE" : "POST" });
    } catch (e) {
      onPatch(post.id, { is_liked: was, likes_count: post.likes_count });
      onToast((e as Error).message);
    }
  }

  // Double tap likes (never unlikes); each further quick tap adds a heart where it lands.
  function mediaTap(e: React.MouseEvent<HTMLElement>) {
    const now = Date.now();
    if (now - lastTap.current < TAP_GAP) {
      const box = e.currentTarget.getBoundingClientRect();
      setBurst((b) => ({ id: (b?.id ?? 0) + 1, x: e.clientX - box.left, y: e.clientY - box.top, rot: Math.round(Math.random() * 40 - 20) }));
      if (!post.is_liked) like();
    }
    lastTap.current = now;
  }

  async function save() {
    if (!user) return onGate("Sign in to save");
    const was = Boolean(post.is_saved);
    const n = post.saves_count ?? 0;
    onPatch(post.id, { is_saved: !was, saves_count: Math.max(0, n + (was ? -1 : 1)) });
    try {
      await api(`/drops/${post.id}/save`, { method: "POST" });
      onToast(was ? "Removed from saved" : "Saved");
    } catch (e) {
      onPatch(post.id, { is_saved: was, saves_count: n });
      onToast((e as Error).message);
    }
  }

  const [undoable, setUndoable] = useState(false);
  useEffect(() => {
    if (!undoable) return;
    const t = window.setTimeout(() => setUndoable(false), VOTE_UNDO_MS);
    return () => window.clearTimeout(t);
  }, [undoable]);

  async function sendVote(i: number | null) {
    if (!post.poll) return;
    const r = await api<PollResult>(`/drops/${post.id}/vote`, i === null ? { method: "DELETE" } : { body: { option_index: i } });
    onPatch(post.id, { poll: { ...post.poll, options: r.options, total_votes: r.total_votes, voted_option: r.voted_option, by_gender: r.by_gender } });
  }

  async function vote(i: number) {
    if (!user) return onGate("Sign in to vote");
    if (!post.poll || post.poll.voted_option !== null) return;
    try {
      await sendVote(i);
      setUndoable(true);
    } catch (e) {
      onToast((e as Error).message);
    }
  }

  async function undoVote() {
    setUndoable(false);
    try {
      await sendVote(null);
    } catch (e) {
      onToast((e as Error).message);
    }
  }

  const canLinkUp = !post.is_admin_drop && !post.is_own_post && post.kind !== "confession";
  const knocked = useKnocked(post.id);
  useEffect(() => { if (user && canLinkUp) loadKnocked(); }, [user, canLinkUp]);
  const knock = () => (user ? onLinkUp(post) : onGate("Sign in to knock"));
  const linkBtn = knocked ? (
    <Link className="linkup knocked" href="/inbox?tab=sent" aria-label="Knocked. See your knocks">
      <Check aria-hidden />
      <span className="knock-label">Knocked · waiting</span>
    </Link>
  ) : (
    <button className="linkup" onClick={knock} aria-label={`Knock on ${post.anonymous_name || "their"} door`}>
      {post.kind === "hookup" ? <HeartFill className="lu-heart" fill="currentColor" strokeWidth={2} aria-hidden /> : <Link2 />}
      <KnockLabel name={post.anonymous_name} />
    </button>
  );

  const left = post.kind === "hookup" ? timeLeft(post.live_until) : null;
  const tags = hookupTags(post.hookup);
  const liveChips = post.kind === "hookup" && (left || post.linkup_count || post.is_own_post || tags.length) ? (
    <div className="live-chips">
      {left ? <span className="hot" title="Hookup confessions delete themselves after 7 days">{left}</span> : post.live_until ? <span>Ended</span> : null}
      {tags.map((t) => <span key={t}>{t}</span>)}
      {post.linkup_count ? <span>{post.linkup_count} linked up</span> : null}
    </div>
  ) : null;

  useEffect(() => { if (!active) setHeld(false); }, [active]);
  const canReport = !post.is_admin_drop && !post.is_own_post;
  const isVideo = Boolean(videoSrc) && !mature;
  function pressStart(e: React.PointerEvent) {
    pressed.current = false;   // a new touch: the long press before it is over
    if (e.button > 0 || (e.target as Element).closest("button, a, input, textarea, select, .rail, .vp-bar, .vp-scrub, .sheet")) return;
    const box = e.currentTarget.getBoundingClientRect();
    const edge = box.width ? (e.clientX - box.left) / box.width : 0.5;
    const timer = window.setTimeout(() => {
      press.current = null;
      pressed.current = true;   // the release that follows isn't a tap
      if (navigator.vibrate) navigator.vibrate(12);
      if (isVideo && (edge < 0.2 || edge > 0.8)) setHeld(true);
      else setMenu(true);
    }, LONG_PRESS_MS);
    press.current = { timer, x: e.clientX, y: e.clientY };
  }
  function pressMove(e: React.PointerEvent) {
    const p = press.current;
    if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > LONG_PRESS_SLOP) pressEnd();
  }
  function pressEnd() {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
    setHeld(false);
  }

  return (
    <article
      onPointerDown={pressStart}
      onPointerMove={pressMove}
      onPointerUp={pressEnd}
      onPointerCancel={pressEnd}
      onPointerLeave={pressEnd}
      onClickCapture={(e) => {
        // Swallow only the release of a long press, never a tap inside the menu it opened.
        if (pressed.current && !(e.target as Element).closest(".sheet")) { pressed.current = false; e.stopPropagation(); e.preventDefault(); }
      }}
      onContextMenu={(e) => { if (press.current || pressed.current) e.preventDefault(); }}
      // Text drops: double tap anywhere on the slide likes it too (taps on buttons and links don't count).
      onClick={hasMedia ? undefined : (e) => { if (!(e.target as HTMLElement).closest("button, a, input, textarea, select, [role=button]")) mediaTap(e); }}
      className={`slide${clear ? " clear" : ""} ${hasMedia ? "has-media" : `g${hash(post.id) % 6}`}${card ? " cc-slide" : textSlide ? " text-slide" : ""}${audioOnly ? " audio-slide" : ""}${canLinkUp && hasMedia ? " has-linkup" : ""}`}
      style={card ? ({ "--cc-tint": CATEGORIES[category].tint } as React.CSSProperties) : undefined}
      data-idx={index}
      data-post={post.id}
    >
      {!hasMedia && burst ? (
        <span key={burst.id} className="heart-burst" style={{ left: burst.x, top: burst.y, ["--rot" as string]: `${burst.rot}deg` }} aria-hidden>
          <Heart filled />
        </span>
      ) : null}
      {hasMedia ? (
        <div className="media" onClick={mediaTap} onClickCapture={expanded ? (e) => { e.stopPropagation(); e.preventDefault(); setExpanded(false); } : undefined}>
          {burst ? (
            <span
              key={burst.id}
              className="heart-burst"
              style={{ left: burst.x, top: burst.y, ["--rot" as string]: `${burst.rot}deg` }}
              aria-hidden
            >
              <Heart filled />
            </span>
          ) : null}
          {slides ? (
            <>
              <div
                ref={carouselRef}
                className="carousel"
                onPointerDown={() => setHandTurned(true)}
                onTouchStart={() => setHandTurned(true)}
                onScroll={(e) => {
                  const el = e.currentTarget;
                  setPage(Math.round(el.scrollLeft / el.clientWidth));
                }}
              >
                {slides.map((src, i) => (
                  <div key={src}>
                    <FitImage src={src} alt={i === 0 ? post.content.slice(0, 100) : ""} priority={near && i === 0} />
                  </div>
                ))}
              </div>
              <div className="dots">
                {slides.map((s, i) => <i key={s} className={i === page ? "on" : ""} />)}
                <span className="dots-count">{page + 1}/{slides.length}</span>
              </div>
            </>
          ) : videoSrc ? (
            <VideoPlayer
              src={fullUrl || post.hls_url || videoSrc}
              fallback={fullUrl ? null : videoSrc}
              poster={post.cover_url || post.card_image_url}
              edit={post.video_edit}
              active={active && !mature && !(locked && previewDone) && !(guestGate && gateDone)}
              stopAt={locked ? pw?.preview_seconds || 3 : guestGate ? gateAt : undefined}
              onStop={() => (locked ? setPreviewDone(true) : setGateDone(true))}
              resumeAt={user ? resumeAt : undefined}
              near={near}
              muted={muted || muteClip}
              rate={held ? 2 : speed}
              holding={held}
              onRewatch={nudgeShare}
            />
          ) : singleImage ? (
            <FitImage src={singleImage} alt={post.content.slice(0, 100)} priority={near} />
          ) : audioOnly && audioSrc ? (
            <AudioStage src={audioSrc} seed={post.id} envelope={post.audio_envelope} captions={post.audio_captions} onUnmute={onToggleMute} explicit={post.sensitivity === "mature" || !!user?.age_verified} active={active && !mature} near={near && !mature} muted={muted} />
          ) : null}
          {(videoSrc || slides || singleImage) && !mature ? <span className="wm" aria-hidden>anonixx</span> : null}
          {videoSrc && locked && previewDone ? (
            <div className="paywall" onClick={(e) => e.stopPropagation()}>
              {post.cover_url ? <div className="paywall-bg" style={{ backgroundImage: `url(${post.cover_url})` }} /> : null}
              <div className="paywall-in">
                <span className="paywall-icon" aria-hidden><Lock strokeWidth={2} /></span>
                <b>The rest is locked</b>
                <p>Unlock once, watch it whenever you want.</p>
                <button type="button" className="btn" onClick={unlock} disabled={unlocking}>
                  {unlocking ? "Unlocking…" : `Unlock for ${pw?.price} coins`}
                </button>
              </div>
            </div>
          ) : null}
          {guestGate && gateDone ? (
            <div className="paywall" onClick={(e) => e.stopPropagation()}>
              {post.cover_url ? <div className="paywall-bg" style={{ backgroundImage: `url(${post.cover_url})` }} /> : null}
              <div className="paywall-in">
                <b>Sign up to keep watching</b>
                <p>Free. No name, no trace.</p>
                <Link href={`/signup?next=${encodeURIComponent(`/drop/${post.id}?t=${gateAt}`)}`} className="btn">Join Anonixx</Link>
                <Link href={`/login?next=${encodeURIComponent(`/drop/${post.id}?t=${gateAt}`)}`} className="pill ghost">Sign in</Link>
              </div>
            </div>
          ) : null}
          {videoSrc && pw ? <span className="paid-pill" aria-label={locked ? `Locked, ${pw.price} coins` : "Unlocked"}>{locked ? `${pw.price} coins` : "🔓 Unlocked"}</span> : null}
        </div>
      ) : null}

      <div className={hasMedia ? "caption" : "text-body"} style={{ position: "relative", zIndex: 2 }}>

        {textSlide && post.font_style ? <link rel="stylesheet" href={DROP_FONTS_HREF} precedence="default" /> : null}
        {card ? (
          <ConfessionCard
            post={post}
            headline={headline}
            // the poster's font stays on the headline; the body is always the plain sans
            fontStyle={post.font_style ? dropFontStyle(post.font_style) : undefined}
            onKnock={knock}
          />
        ) : null}
        {!card && post.content ? (
          <Text
            ref={textRef as React.RefObject<HTMLParagraphElement>}
            // until measured, CSS clamps it so the first paint never overflows
            className={`confession${hasMedia && short === undefined ? " clamp" : ""}${textSlide ? " clamp-text" : ""}${segs ? " marked" : ""}`}
            style={textSlide ? dropFontStyle(post.font_style) : undefined}
            onClick={mediaLong ? () => toggleCaption() : undefined}
          >
            {mediaLong && short && !expanded ? (
              <>
                {short.hook ? <span className={hookClass}>{short.rest ? (parts?.inline ? `${short.hook} ` : short.hook) : `${short.hook}…`}</span> : null}
                {short.rest ? (segs ? <><Marks segs={sliceSegs(segs, short.rest.length)} />…</> : `${short.rest}…`) : null}{" "}<button type="button" className="more-inline" onClick={toggleCaption}>more</button>
              </>
            ) : parts ? (
              <><span className={hookClass}>{parts.inline && parts.rest ? `${parts.hook} ` : parts.hook}</span>{parts.rest}</>
            ) : segs ? <Marks segs={segs} /> : post.content}
            {mediaLong && expanded ? <>{" "}<button type="button" className="more-inline" onClick={toggleCaption}>less</button></> : null}
          </Text>
        ) : null}
        {hasMedia && post.content ? <p ref={measureRef} className={`confession caption-measure${segs ? " marked" : ""}`} aria-hidden /> : null}
        {longText && !card ? (
          <button className="read-full" onClick={() => setFullText(true)}>Read full confession</button>
        ) : null}
        {card ? null : liveChips}
        {post.offer ? (
          <div className="drop-offer">
            <a href={`${API_URL}/ads/${post.offer.id}/go?d=${post.id}&v=${encodeURIComponent(getDeviceId())}`}
              target="_blank" rel="sponsored noopener noreferrer" className="drop-offer-btn">{post.offer.cta}</a>
            <small>Sponsored · {post.offer.name}. {post.offer.disclosure}</small>
          </div>
        ) : null}
        {canLinkUp && !hasMedia && !card ? linkBtn : null}

        {post.poll ? <PollView poll={post.poll} content={post.content || ""} onVote={vote} onUndo={undoable ? undoVote : undefined} /> : null}

        {audioSrc && !audioOnly && near && !mature ? <audio className="voice" controls preload="none" src={audioSrc} /> : null}
      </div>

      {ambient && near ? <AmbientSound src={ambient.url} start={ambient.start} volume={ambient.volume} play={active && !muted} /> : null}

      <div className="rail">
        {user?.is_super_admin ? <LiveNow /> : null}
        {!post.is_admin_drop && post.user_id ? (
          <button
            onClick={() => (user ? onProfile(post) : onGate("Sign in to see who"))}
            aria-label={`Open ${post.anonymous_name || "their"} profile`}
            className="r-ava"
          >
            <AuthorAvatar src={post.avatar_url} seed={post.user_id} name={post.anonymous_name} gender={post.author_gender} size={44} />
          </button>
        ) : null}
        <button onClick={like} aria-label="Like" className={`r-act r-like${post.is_liked ? " liked on" : ""}`}>
          <Heart filled={Boolean(post.is_liked)} />{post.likes_count ? compact(post.likes_count) : null}
        </button>
        <button onClick={() => onComments(post)} aria-label="Comments" className="r-act r-cmt">
          <Comment />{post.thread_count ? compact(post.thread_count) : null}
        </button>
        <button onClick={save} aria-label="Save" className={`r-act r-save${post.is_saved ? " on" : ""}`}>
          <Bookmark filled={Boolean(post.is_saved)} />{post.saves_count ? compact(post.saves_count) : null}
        </button>
        <button onClick={() => onShare(post)} aria-label="Share" className="r-act r-share">
          <Share />
        </button>
        {QUICK_WHATSAPP ? (
          <button onClick={() => { setNudge(false); onWhatsApp(post); }} aria-label="Share on WhatsApp" className={`r-act r-wa${nudge ? " nudge" : ""}`}>
            <WhatsAppIcon />
            {nudge ? <span className="share-tip" aria-live="polite">Send this to someone</span> : null}
          </button>
        ) : null}
        {user?.is_super_admin && post.is_admin_drop ? (
          <button onClick={() => { router.push(`/admin/posts?edit=${post.id}`); }} aria-label="Edit drop" title="Edit drop" className="r-act r-edit">
            <Pencil aria-hidden />
          </button>
        ) : null}
        {muted && ((videoSrc && !slides && !mature) || (audioOnly && !mature) || ambient) ? (
          <button onClick={onToggleMute} aria-label="Turn sound on" className="sound-rail r-act r-sound">
            <SoundOff />
          </button>
        ) : null}
      </div>

      {canLinkUp && hasMedia ? linkBtn : null}

      {menu ? (
        <Sheet onClose={() => setMenu(false)} closeX>
          <div className="post-menu">
            {isVideo ? (
              <div className="opt-row pm-speed">
                <span className="pm-ic"><Gauge /></span>Speed
                <span className="pm-chips">
                  {SPEEDS.map((v) => (
                    <button key={v} type="button" className={speed === v ? "on" : ""} onClick={() => { onSpeed(v); setMenu(false); }}>{v}x</button>
                  ))}
                </span>
              </div>
            ) : null}
            <button className="opt-row" onClick={() => { setMenu(false); save(); }}>
              <span className="pm-ic"><LBookmark fill={post.is_saved ? "currentColor" : "none"} /></span>{post.is_saved ? "Saved" : "Save"}
            </button>
            <button className="opt-row" onClick={() => { setMenu(false); onShare(post); }}>
              <span className="pm-ic"><Share2 /></span>Share
            </button>
            <button className="opt-row" onClick={() => { setMenu(false); onCopyLink(post); }}>
              <span className="pm-ic"><LLink2 /></span>Copy link
            </button>
            <button className="opt-row" onClick={() => { setMenu(false); onClear(); }}>
              <span className="pm-ic"><Maximize /></span>Clear display
            </button>
            <button className="opt-row" onClick={() => { setMenu(false); window.location.assign(`/search?like=${encodeURIComponent(post.id)}`); }}>
              <span className="pm-ic"><Sparkles /></span>More like this
            </button>
            {canReport ? (
              <button className="opt-row" onClick={() => { setMenu(false); onNotInterested(post); }}>
                <span className="pm-ic"><EyeOff /></span>Not interested
              </button>
            ) : null}
            {canReport ? (
              <button className="opt-row pm-danger" onClick={() => { setMenu(false); user ? onReport(post) : onGate("Sign in to report"); }}>
                <span className="pm-ic"><LFlag /></span>Report or block
              </button>
            ) : null}
            {isVideo ? <p className="pm-tip">Hold either edge for 2x.</p> : null}
          </div>
        </Sheet>
      ) : null}

      {fullText ? (
        <Sheet onClose={() => setFullText(false)}>
          <p className="full-text">{post.content}</p>
        </Sheet>
      ) : null}

      {mature ? (
        post.blur ? (
          <button className="mature-veil veil-soft" onClick={() => setRevealed(true)}>
            <span className="veil-icon" aria-hidden><EyeOff /></span>
            <strong>Disturbing content</strong>
            <span className="veil-tap">Tap to see</span>
          </button>
        ) : (
          <button className="mature-veil" onClick={allowMature}>
            <strong>Mature content</strong>
            <span>Adults only. Tap once and you won&apos;t be asked again.</span>
          </button>
        )
      ) : null}
    </article>
  );
}

export default memo(Slide);
