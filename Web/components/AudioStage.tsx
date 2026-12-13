"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Play, Volume2 } from "lucide-react";
import { TAP_GAP } from "./VideoPlayer";
import { ICON_GRID, SPARKLE, SPLASHES, SPLASH_H, SPLASH_W, WALL_H, WALL_W, UNPLAYED_ALPHA, WAVE_BARS, bestMoment, buildWall, captionAt, clock, levelAt, waveColor, waveFrame, type Caption } from "@/lib/doodleWall";

const FRAME_MS = 100;   // the envelope's step: one frame per measured moment of sound
const IDLE_LEVEL = 0.3;

/** An audio drop shown like a video: a doodle wall unique to the drop with coral splashes, lighting up with the voice,
 *  a wave you can drag to jump, the time and subtitles under it, "Tap for sound" while muted, tap to pause, and the
 *  progress line along the bottom with a dot on the best part. */
export default function AudioStage({ src, seed, envelope, captions, explicit, active, near, muted, onUnmute }: {
  src: string; seed: string; envelope?: string | null; captions?: Caption[] | null; explicit: boolean;
  active: boolean; near: boolean; muted: boolean; onUnmute?: () => void;
}) {
  const ref = useRef<HTMLAudioElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const waveBox = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; on: boolean } | null>(null);

  const bars = useRef<(HTMLElement | null)[]>([]);
  const shadeRef = useRef<HTMLSpanElement>(null);
  const glowRef = useRef<HTMLSpanElement>(null);
  const splashRef = useRef<SVGSVGElement>(null);
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(0);
  const [buffering, setBuffering] = useState(false);
  const bufTimer = useRef<number | null>(null);
  const wall = useMemo(() => buildWall(seed, explicit), [seed, explicit]);
  const colors = useMemo(() => Array.from({ length: WAVE_BARS }, (_, i) => waveColor(i)), []);
  const dims = useMemo(() => Array.from({ length: WAVE_BARS }, (_, i) => waveColor(i, UNPLAYED_ALPHA)), []);
  const best = useMemo(() => bestMoment(envelope), [envelope]);

  const stalled = () => { if (bufTimer.current === null) bufTimer.current = window.setTimeout(() => setBuffering(true), 600); };
  const flowing = () => { if (bufTimer.current !== null) { window.clearTimeout(bufTimer.current); bufTimer.current = null; } setBuffering(false); };
  useEffect(() => () => { if (bufTimer.current !== null) window.clearTimeout(bufTimer.current); }, []);

  useEffect(() => {
    if (ref.current) ref.current.muted = muted;
  }, [muted, near]);

  useEffect(() => {
    const a = ref.current;
    if (!a) return;
    setPaused(false);
    if (active) a.play().catch(() => setPlaying(false));
    else a.pause();
  }, [active, near]);

  const pausedAt = playing ? 0 : t;
  // The bars follow the sound itself (beats land in the middle and travel out); played bars light up in
  // full colour up to a white playhead. The wall's light follows the voice too. Painted without re-rendering React.
  useEffect(() => {
    const paint = () => {
      const a = ref.current;
      const time = a?.currentTime ?? 0;
      const progress = a?.duration ? time / a.duration : 0;
      const head = progress > 0 ? Math.min(WAVE_BARS - 1, Math.floor(progress * WAVE_BARS)) : -1;
      const level = playing ? levelAt(envelope, time) : IDLE_LEVEL;
      if (shadeRef.current) shadeRef.current.style.opacity = (1 - level * 0.55).toFixed(3);
      if (glowRef.current) glowRef.current.style.opacity = (0.2 + level * 0.8).toFixed(3);
      if (splashRef.current) splashRef.current.style.opacity = (0.75 + level * 0.25).toFixed(3);
      const hs = waveFrame(envelope, time);
      bars.current.forEach((el, i) => {
        if (!el) return;
        el.style.transform = `scaleY(${hs[i].toFixed(3)})`;
        el.style.background = i < head ? colors[i] : i === head ? "#fff" : dims[i];
      });
    };
    paint();
    if (!playing) return;
    let raf = 0;
    let last = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (now - last < FRAME_MS) return;
      last = now;
      paint();
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, envelope, colors, dims, pausedAt]);

  // A single tap pauses or plays; a quick second tap is the slide's double-tap like.
  const lastTap = useRef(0);
  const tapTimer = useRef<number | null>(null);
  useEffect(() => () => { if (tapTimer.current) window.clearTimeout(tapTimer.current); }, []);
  function tap() {
    const now = Date.now();
    if (tapTimer.current) window.clearTimeout(tapTimer.current);
    tapTimer.current = null;
    if (now - lastTap.current >= TAP_GAP) tapTimer.current = window.setTimeout(() => { tapTimer.current = null; toggle(); }, TAP_GAP);
    lastTap.current = now;
  }

  function toggle() {
    const a = ref.current;
    if (!a) return;
    if (a.paused) { setPaused(false); a.play().catch(() => {}); }
    else { setPaused(true); a.pause(); }
  }

  function seek(clientX: number, el: HTMLElement | null = track.current) {
    const a = ref.current;
    const box = el?.getBoundingClientRect();
    if (!a || !box || !a.duration) return;
    a.currentTime = Math.min(1, Math.max(0, (clientX - box.left) / box.width)) * a.duration;
    setT(a.currentTime);
  }

  function nudge(by: number) {
    const a = ref.current;
    if (!a || !a.duration) return;
    a.currentTime = Math.min(a.duration, Math.max(0, a.currentTime + by));
    setT(a.currentTime);
  }

  const wallArt = useMemo(() => (
    <svg className="awall" viewBox={`0 0 ${WALL_W} ${WALL_H}`} preserveAspectRatio="xMidYMid slice" aria-hidden fill="none" strokeLinecap="round" strokeLinejoin="round">
      {wall.doodles.map((d, i) => (
        <g key={i} opacity={d.o} transform={`translate(${d.x} ${d.y}) scale(${d.s / ICON_GRID}) rotate(${d.r} 32 32)`}>
          <g stroke={d.color} strokeWidth={1.15}>
            {d.paths.map((p, k) => <path key={k} d={p} />)}
          </g>
        </g>
      ))}
    </svg>
  ), [wall]);

  const progress = dur ? t / dur : 0;

  return (
    <div
      className={`astage${playing ? " on" : ""}`}
      style={{ ["--aw-rgb" as string]: wall.rgb }}
      onClick={tap}
    >
      {near ? (
        <audio
          ref={ref}
          src={src}
          preload="metadata"
          loop
          muted={muted}
          playsInline
          onPlay={() => setPlaying(true)}
          onPause={() => { setPlaying(false); flowing(); }}
          onWaiting={stalled}
          onStalled={stalled}
          onPlaying={flowing}
          onCanPlay={flowing}
          onLoadedMetadata={(e) => setDur(e.currentTarget.duration || 0)}
          onTimeUpdate={(e) => setT(e.currentTarget.currentTime)}
        />
      ) : null}
      {wallArt}
      <span ref={shadeRef} className="awall-shade" aria-hidden />
      <span ref={glowRef} className="awall-glow" aria-hidden />
      <svg
        ref={splashRef}
        className="asplash"
        viewBox={`0 0 ${SPLASH_W} ${SPLASH_H}`}
        preserveAspectRatio="xMidYMid slice"
        aria-hidden
        style={{ transform: `scale(${wall.flip[0]}, ${wall.flip[1]})` }}
      >
        {SPLASHES.map((p, i) => (
          p.line
            ? <path key={i} d={p.d} fill="none" stroke="#FF634A" strokeWidth={1.6} strokeOpacity={p.o} strokeLinejoin="round" />
            : <path key={i} d={p.d} fill="#FF634A" fillOpacity={p.o} />
        ))}
      </svg>
      <svg className="astars" viewBox={`0 0 ${WALL_W} ${WALL_H}`} preserveAspectRatio="xMidYMid slice" aria-hidden>
        {wall.stars.map((st, i) => <circle key={i} cx={st.x} cy={st.y} r={st.size / 2} fill="#FF634A" opacity={st.o} />)}
        {wall.sparkles.map((sp, i) => (
          <path key={i} className="astar-tw" d={SPARKLE} fill="#FF634A" opacity={sp.o}
            transform={`translate(${sp.x} ${sp.y}) scale(${sp.s})`} style={{ animationDelay: `${-i * 0.9}s` }} />
        ))}
      </svg>
      <div className="astage-mid">
        {active && muted && onUnmute ? (
          <button type="button" className="astage-sound" onClick={(e) => { e.stopPropagation(); onUnmute(); }}>
            <Volume2 aria-hidden /> Tap for sound
          </button>
        ) : null}
        <div
          ref={waveBox}
          className="astage-wave"
          role="slider"
          tabIndex={active ? 0 : -1}
          aria-label="Drag to jump"
          aria-valuemin={0}
          aria-valuemax={Math.round(dur)}
          aria-valuenow={Math.round(t)}
          aria-valuetext={`${clock(t)} of ${clock(dur)}`}
          onClick={(e) => { e.stopPropagation(); seek(e.clientX, waveBox.current); }}
          onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY, on: false }; }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            if (!d.on && Math.abs(e.clientX - d.x) > 8 && Math.abs(e.clientX - d.x) > Math.abs(e.clientY - d.y)) {
              d.on = true;
              e.currentTarget.setPointerCapture(e.pointerId);
            }
            if (d.on) seek(e.clientX, waveBox.current);
          }}
          onPointerUp={() => { drag.current = null; }}
          onPointerCancel={() => { drag.current = null; }}
          onKeyDown={(e) => { if (e.key === "ArrowRight") nudge(5); else if (e.key === "ArrowLeft") nudge(-5); }}
        >
          {colors.map((c, i) => (
            <i key={i} ref={(el) => { bars.current[i] = el; }} style={{ background: dims[i] }} />
          ))}
        </div>
        {dur ? <span className="astage-time">{clock(t)} / {clock(dur)}</span> : null}
        {captions?.length ? <p className="astage-sub" aria-live="polite">{captionAt(captions, t)}</p> : null}
      </div>
      {active && paused ? <span className="play-badge" aria-hidden><Play fill="currentColor" strokeWidth={0} /></span> : null}
      {active ? (
        <div
          ref={track}
          className="vp-scrub"
          role="slider"
          aria-label="Seek"
          aria-valuemin={0}
          aria-valuemax={Math.round(dur)}
          aria-valuenow={Math.round(t)}
          onClick={(e) => { e.stopPropagation(); seek(e.clientX); }}
        >
          <span className="vp-progress"><span style={{ width: `${progress * 100}%` }} /></span>
          {best !== null ? <span className="vp-best" style={{ left: `${best * 100}%` }} title="Best part" aria-hidden /> : null}
          {buffering ? <span className="vp-buffer" aria-hidden /> : null}
        </div>
      ) : null}
    </div>
  );
}
