"use client";
import { useEffect, useRef, useState } from "react";
import { videoFills } from "@/lib/mediaFit";
import { fmtTime, isTimed, type VideoEdit } from "@/lib/videoEdit";
import VideoOverlays from "./VideoOverlays";
import { useReconnected } from "@/lib/reconnect";
import { Play } from "lucide-react";

type Props = {
  src: string;
  // Played instead when the HLS pieces can't load (e.g. storage refuses the request).
  fallback?: string | null;
  poster?: string | null;
  active: boolean;
  near: boolean;
  muted: boolean;
  edit?: VideoEdit | null;
  rate?: number;
  // An edge is being held for 2x.
  holding?: boolean;
  // Paid drop preview: pause here (instead of looping) and report it.
  stopAt?: number;
  onStop?: () => void;
  // Start here once (back from signing up mid-video).
  resumeAt?: number;
  // Fires once when the clip has played to the end twice (a rewatch).
  onRewatch?: () => void;
};

// Only the active slide plays; neighbours preload metadata; the rest show a poster.
// Tap to pause/play, drag the bottom bar to scrub, speed from the long-press menu (`rate`),
// ←/→ jump 5s on desktop. Phone-shaped videos fill the screen; others sit over a blurred copy.
const PlayIcon = () => <Play fill="currentColor" strokeWidth={0} aria-hidden />;

const KEY_JUMP = 5;
export const TAP_GAP = 250;

export default function VideoPlayer({ src: preferred, fallback, poster, active, near, muted, edit, rate = 1, holding = false, stopAt, onStop, resumeAt, onRewatch }: Props) {
  const resumed = useRef(false);
  const plays = useRef({ last: 0, done: 0 });
  const ref = useRef<HTMLVideoElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [landscape, setLandscape] = useState(false);
  // Upright videos fill the frame; square and sideways ones are letterboxed (lib/mediaFit).
  const refit = () => {
    const v = ref.current;
    if (v?.videoWidth) setLandscape(!videoFills(v.videoWidth, v.videoHeight));
  };
  const [paused, setPaused] = useState(false);
  const [scrub, setScrub] = useState<number | null>(null); // seconds into the clip while dragging
  const [len, setLen] = useState(0);
  // Slow network: the TikTok-style line sweeps along the bottom while the video stalls.
  const [buffering, setBuffering] = useState(false);
  const bufTimer = useRef<number | null>(null);
  const stalled = () => { if (bufTimer.current === null) bufTimer.current = window.setTimeout(() => setBuffering(true), 600); };
  const flowing = () => { if (bufTimer.current !== null) { window.clearTimeout(bufTimer.current); bufTimer.current = null; } setBuffering(false); };
  useEffect(() => () => { if (bufTimer.current !== null) window.clearTimeout(bufTimer.current); }, []);
  const scrubbing = useRef(false);
  const resume = useRef(false);
  // A tap pauses after TAP_GAP, so a double tap (a like, in Slide) never pauses.
  const lastTap = useRef(0);
  const tapTimer = useRef<number | null>(null);
  // Trimmed clips play (and loop) only their window; untrimmed ones use the whole file.
  const start = edit?.start ?? 0;
  const end = edit?.end ?? 0;
  // Text timed in the studio shows on the clip's own clock (0 = the first frame that plays).
  const timed = !!edit?.overlays?.some(isTimed);
  const [now, setNow] = useState(0);

  // Stream videos are HLS: native in Safari, hls.js elsewhere. Only the active slide loads segments.
  const [hlsFailed, setHlsFailed] = useState(false);
  const src = hlsFailed && fallback ? fallback : preferred;
  const hls = src.includes(".m3u8");
  const giveUpHls = () => { if (hls && fallback) setHlsFailed(true); };
  const hlsRef = useRef<{ startLoad(): void; stopLoad(): void; destroy(): void } | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  useReconnected(() => {
    const v = ref.current;
    if (!v || !activeRef.current || paused) return;
    if (hlsRef.current) hlsRef.current.startLoad();
    else if (v.error) {
      const at = v.currentTime;
      v.addEventListener("loadedmetadata", () => { v.currentTime = at; }, { once: true });
      v.load();
    }
    v.play().catch(() => {});
  });
  useEffect(() => {
    const v = ref.current;
    if (!hls || !near || !v) return;
    if (v.canPlayType("application/vnd.apple.mpegurl")) {
      v.preload = activeRef.current ? "auto" : "none";
      v.src = src;
      return;
    }
    let dead = false;
    import("hls.js").then(({ default: Hls }) => {
      if (dead || !Hls.isSupported()) return;
      const h = new Hls({ autoStartLoad: false, capLevelToPlayerSize: true, maxBufferLength: 12 });
      // A neighbour fetches just its first segment (one 4s piece of watch time), so a
      // swipe lands on a frame instead of black; the rest waits until it's on screen.
      h.on(Hls.Events.MANIFEST_PARSED, () => {
        h.startLoad(start);
        if (activeRef.current) v.play().catch(() => {});
      });
      h.on(Hls.Events.ERROR, (_e, data) => { if (data.fatal) giveUpHls(); });
      h.on(Hls.Events.FRAG_BUFFERED, () => {
        if (!activeRef.current) h.stopLoad();
      });
      h.loadSource(src);
      h.attachMedia(v);
      hlsRef.current = h;
    }).catch(() => {});
    return () => { dead = true; hlsRef.current?.destroy(); hlsRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hls, near, src]);
  useEffect(() => {
    const v = ref.current;
    if (!hls || !v) return;
    if (hlsRef.current) {
      if (active) hlsRef.current.startLoad();
      else hlsRef.current.stopLoad();
    } else if (active) {
      v.preload = "auto";
    }
  }, [hls, active]);

  useEffect(() => {
    const v = ref.current;
    if (v) { v.muted = muted; v.volume = Math.min(1, Math.max(0, edit?.volume ?? 1)); }
  }, [muted, near, edit?.volume]);

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (active) {
      setPaused(false);
      v.play().catch(() => {});
    } else {
      v.pause();
      v.currentTime = start;
      if (bar.current) bar.current.style.width = "0%";
      plays.current = { last: 0, done: 0 };
    }
  }, [active, near, start, src]);

  const windowEnd = (v: HTMLVideoElement) => end || v.duration || 0;

  function paint(v: HTMLVideoElement) {
    const to = windowEnd(v);
    if (bar.current && to > start) bar.current.style.width = `${Math.min(100, Math.max(0, ((v.currentTime - start) / (to - start)) * 100))}%`;
  }

  function seekTo(v: HTMLVideoElement, t: number) {
    // stay just inside the window so the loop check doesn't bounce it back to the start
    const clamped = Math.min(Math.max(start, t), windowEnd(v) - 0.05);
    v.currentTime = clamped;
    paint(v);
    return clamped;
  }

  // ←/→ jump 5s on the video that's on screen.
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const v = ref.current;
      if (!v || !v.duration) return;
      e.preventDefault();
      seekTo(v, v.currentTime + (e.key === "ArrowRight" ? KEY_JUMP : -KEY_JUMP));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, start, end]);

  function tap() {
    const now = Date.now();
    if (tapTimer.current) window.clearTimeout(tapTimer.current);
    tapTimer.current = null;
    if (now - lastTap.current >= TAP_GAP) {
      tapTimer.current = window.setTimeout(() => { tapTimer.current = null; togglePlay(); }, TAP_GAP);
    }
    lastTap.current = now;
  }
  useEffect(() => () => { if (tapTimer.current) window.clearTimeout(tapTimer.current); }, []);

  function togglePlay() {
    const v = ref.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
      setPaused(false);
    } else {
      v.pause();
      setPaused(true);
    }
  }

  // ── scrub: drag anywhere along the bottom bar ──
  function scrubAt(clientX: number) {
    const v = ref.current;
    const box = track.current?.getBoundingClientRect();
    if (!v || !box || !v.duration) return;
    const frac = Math.min(1, Math.max(0, (clientX - box.left) / box.width));
    const t = seekTo(v, start + frac * (windowEnd(v) - start));
    setScrub(t - start);
  }

  function scrubStart(e: React.PointerEvent) {
    e.stopPropagation();
    const v = ref.current;
    if (!v || !v.duration) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    scrubbing.current = true;
    resume.current = !v.paused;
    v.pause();
    setLen(windowEnd(v) - start);
    scrubAt(e.clientX);
  }

  function scrubEnd(e: React.PointerEvent) {
    if (!scrubbing.current) return;
    e.stopPropagation();
    scrubbing.current = false;
    setScrub(null);
    const v = ref.current;
    if (v && resume.current) v.play().catch(() => {});
  }

  // Speed comes from the post's long-press menu, or 2x while an edge is held.
  useEffect(() => {
    const v = ref.current;
    if (v) v.playbackRate = rate;
  }, [rate, near]);

  if (!near) {
    return <div className="video-poster" style={poster ? { backgroundImage: `url(${poster})` } : undefined} />;
  }

  return (
    <div
      className={`vp ${landscape ? "wide" : "tall"}`}
      onClick={tap}
    >
      {landscape && poster ? <div className="vp-blur" style={{ backgroundImage: `url(${poster})` }} /> : null}
      <video
        ref={ref}
        // "#t=" makes mobile browsers paint the opening frame of an MP4 with no poster
        src={hls ? undefined : poster || src.includes("#") ? src : `${src}#t=${Math.max(0.001, start)}`}
        poster={poster || undefined}
        muted
        loop={!end}
        playsInline
        preload={active ? "auto" : "metadata"}
        onError={giveUpHls}
        onWaiting={stalled}
        onStalled={stalled}
        onPlaying={flowing}
        onCanPlay={flowing}
        onPause={flowing}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          refit();
          if (resumeAt && !resumed.current) { resumed.current = true; v.currentTime = resumeAt; }
          else if (start && v.currentTime < start) v.currentTime = start;
          // A paused neighbour: seeking makes the browser decode and paint its first
          // frame now (some phones otherwise leave it black until play).
          else if (!activeRef.current && v.paused) v.currentTime = Math.max(0.001, start);
        }}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          if (scrubbing.current) return;
          if (stopAt && v.currentTime >= stopAt - 0.3) {
            v.pause();
            onStop?.();
            return;
          }
          if (timed) setNow(Math.max(0, v.currentTime - start));
          // A jump back to the start after the end is one full play; the second one is a rewatch.
          const p = plays.current;
          const to = windowEnd(v);
          if (to > start && p.last >= to - 1 && v.currentTime < p.last - 1 && ++p.done === 2) onRewatch?.();
          p.last = v.currentTime;
          if (end && (v.currentTime >= end || v.currentTime < start - 0.25)) {
            v.currentTime = start;
            if (v.paused && active && !paused) v.play().catch(() => {});
          }
          paint(v);
        }}
        onEnded={(e) => {
          // a window ending exactly at the file's end: loop back to its start ourselves
          if (!end) return;
          const v = e.currentTarget;
          v.currentTime = start;
          if (active) v.play().catch(() => {});
        }}
      />
      <VideoOverlays overlays={edit?.overlays} time={timed ? now : undefined} />
      {paused && scrub === null ? <span className="play-badge" aria-hidden><PlayIcon /></span> : null}
      {rate !== 1 ? <span className="vp-fast" aria-live="polite">{rate}x{holding ? <i aria-hidden> ▶▶</i> : null}</span> : null}
      {scrub !== null ? <span className="vp-time" aria-hidden><b>{fmtTime(scrub)}</b> / {fmtTime(len)}</span> : null}
      {active ? (
        <div
          ref={track}
          className={`vp-scrub${scrub !== null ? " on" : ""}`}
          role="slider"
          aria-label="Seek"
          aria-valuemin={0}
          aria-valuemax={Math.round(len)}
          aria-valuenow={Math.round(scrub ?? 0)}
          onPointerDown={scrubStart}
          onPointerMove={(e) => { if (scrubbing.current) { e.stopPropagation(); scrubAt(e.clientX); } }}
          onPointerUp={scrubEnd}
          onPointerCancel={scrubEnd}
          onClick={(e) => e.stopPropagation()}
        >
          <span className="vp-progress"><span ref={bar} /></span>
          {buffering ? <span className="vp-buffer" aria-hidden /> : null}
        </div>
      ) : null}
    </div>
  );
}
