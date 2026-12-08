"use client";
import { useEffect, useRef, useState } from "react";
import { fillsFrame } from "@/lib/mediaFit";
import { editLength, filterCss, fmtTime, isTimed, type VideoEdit } from "@/lib/videoEdit";
import VideoOverlays from "./VideoOverlays";
import { Play } from "lucide-react";

type Props = {
  src: string;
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
};

// Only the active slide plays; neighbours preload metadata; the rest show a poster.
// Tap to pause/play, drag the bottom bar to scrub, speed from the long-press menu (`rate`),
// ←/→ jump 5s on desktop. Phone-shaped videos fill the screen; others sit over a blurred copy.
const PlayIcon = () => <Play fill="currentColor" strokeWidth={0} aria-hidden />;

const KEY_JUMP = 5;
export const TAP_GAP = 250;

export default function VideoPlayer({ src, poster, active, near, muted, edit, rate = 1, holding = false, stopAt, onStop, resumeAt }: Props) {
  const resumed = useRef(false);
  const ref = useRef<HTMLVideoElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [landscape, setLandscape] = useState(false);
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
  // An edit with several clips plays them in order, each its own window and speed.
  const clips = edit?.clips?.length ? edit.clips : null;
  const [ci, setCi] = useState(0);
  const clip = clips ? clips[Math.min(ci, clips.length - 1)] : null;
  const pendingSeek = useRef<number | null>(null);
  const fileSrc = clip ? clip.url : src;
  const start = clip ? clip.start : edit?.start ?? 0;
  const end = clip ? clip.end : edit?.end ?? 0;
  const speed = clip ? clip.speed || 1 : edit?.speed || 1;
  const before = clips ? clips.slice(0, ci).reduce((n, c) => n + (c.end - c.start) / (c.speed || 1), 0) : 0;
  const timed = !!edit?.overlays?.some(isTimed);
  const [now, setNow] = useState(0);   // seconds into the edited video, for timed text
  const voiceRef = useRef<HTMLAudioElement>(null);
  const outT = (v: HTMLVideoElement) => before + Math.max(0, v.currentTime - start) / speed;

  // Stream videos are HLS: native in Safari, hls.js elsewhere. Only the active slide loads segments.
  const hls = !clips && src.includes(".m3u8");
  const hlsRef = useRef<{ startLoad(): void; stopLoad(): void; destroy(): void } | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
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
    const a = voiceRef.current;
    if (a) a.muted = muted;
  }, [muted, near, edit?.volume]);

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (active) {
      setPaused(false);
      v.play().catch(() => {});
    } else {
      v.pause();
      voiceRef.current?.pause();
      if (clips && ci !== 0) setCi(0);
      else v.currentTime = start;
      if (bar.current) bar.current.style.width = "0%";
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, near, start]);

  const windowEnd = (v: HTMLVideoElement) => end || v.duration || 0;
  const total = (v: HTMLVideoElement) => (clips ? editLength(edit) : (windowEnd(v) - start) / speed);

  function paint(v: HTMLVideoElement) {
    const len = total(v);
    if (bar.current && len > 0) bar.current.style.width = `${Math.min(100, Math.max(0, (outT(v) / len) * 100))}%`;
  }

  // Keeps the voiceover on the video's clock.
  function syncVoice(v: HTMLVideoElement) {
    const a = voiceRef.current;
    if (!a) return;
    const want = outT(v);
    if (v.paused || want >= (a.duration || Infinity)) { if (!a.paused) a.pause(); return; }
    if (Math.abs(a.currentTime - want) > 0.35) a.currentTime = want;
    a.playbackRate = rate;
    if (a.paused) a.play().catch(() => {});
  }

  function nextClip() {
    if (!clips) return;
    pendingSeek.current = null;
    setCi((i) => (i + 1) % clips.length);
  }

  // Seek on the edited timeline (seconds out), across clips.
  function seekOut(v: HTMLVideoElement, t: number) {
    if (!clips) return (seekTo(v, start + t * speed) - start) / speed;
    let left = Math.max(0, t);
    for (let i = 0; i < clips.length; i++) {
      const c = clips[i];
      const len = (c.end - c.start) / (c.speed || 1);
      if (left < len || i === clips.length - 1) {
        const fileT = Math.min(c.start + left * (c.speed || 1), c.end - 0.05);
        if (i === ci) seekTo(v, fileT);
        else { pendingSeek.current = fileT; setCi(i); }
        return t;
      }
      left -= len;
    }
    return t;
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
      seekOut(v, outT(v) + (e.key === "ArrowRight" ? KEY_JUMP : -KEY_JUMP));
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
    setScrub(seekOut(v, frac * total(v)));
  }

  function scrubStart(e: React.PointerEvent) {
    e.stopPropagation();
    const v = ref.current;
    if (!v || !v.duration) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    scrubbing.current = true;
    resume.current = !v.paused;
    v.pause();
    setLen(total(v));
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
    if (v) v.playbackRate = rate * speed;
  }, [rate, near, speed, ci]);

  if (!near) {
    return <div className="video-poster" style={poster ? { backgroundImage: `url(${poster})` } : undefined} />;
  }

  return (
    <div
      className={`vp ${landscape ? "land" : "port"}`}
      onClick={tap}
    >
      {landscape && poster ? <div className="vp-blur" style={{ backgroundImage: `url(${poster})` }} /> : null}
      <video
        ref={ref}
        // "#t=" makes mobile browsers paint the opening frame of an MP4 with no poster
        src={hls ? undefined : poster || fileSrc.includes("#") ? fileSrc : `${fileSrc}#t=${Math.max(0.001, start)}`}
        style={edit?.filter && edit.filter !== "none" ? { filter: filterCss(edit.filter) } : undefined}
        poster={poster || undefined}
        muted
        loop={!end}
        playsInline
        preload="auto"
        onWaiting={stalled}
        onStalled={stalled}
        onPlaying={flowing}
        onCanPlay={flowing}
        onPause={() => { flowing(); voiceRef.current?.pause(); }}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          setLandscape(!fillsFrame(v.videoWidth, v.videoHeight, v.parentElement));
          v.playbackRate = rate * speed;
          if (clips) {
            v.currentTime = pendingSeek.current ?? start;
            pendingSeek.current = null;
            if (activeRef.current && !paused) v.play().catch(() => {});
          } else if (resumeAt && !resumed.current) { resumed.current = true; v.currentTime = resumeAt; }
          else if (start && v.currentTime < start) v.currentTime = start;
          // A paused neighbour: seeking makes the browser decode and paint its first
          // frame now (some phones otherwise leave it black until play).
          else if (!activeRef.current && v.paused) v.currentTime = Math.max(0.001, start);
        }}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          if (scrubbing.current) return;
          if (stopAt && (clips ? outT(v) >= stopAt - (edit?.start ?? 0) - 0.3 : v.currentTime >= stopAt - 0.3)) {
            v.pause();
            onStop?.();
            return;
          }
          if (timed) setNow(outT(v));
          syncVoice(v);
          if (clips && v.currentTime >= end - 0.05) { nextClip(); return; }
          if (end && (v.currentTime >= end || v.currentTime < start - 0.25)) {
            v.currentTime = start;
            if (v.paused && active && !paused) v.play().catch(() => {});
          }
          paint(v);
        }}
        onEnded={(e) => {
          // a window ending exactly at the file's end: loop back to its start ourselves
          if (clips) { nextClip(); return; }
          if (!end) return;
          const v = e.currentTarget;
          v.currentTime = start;
          if (active) v.play().catch(() => {});
        }}
      />
      {edit?.voice?.url ? <audio ref={voiceRef} src={edit.voice.url} preload="auto" muted={muted} onLoadedMetadata={(e) => { e.currentTarget.volume = Math.min(1, Math.max(0, edit.voice?.volume ?? 1)); }} /> : null}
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
