"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Play } from "lucide-react";
import { TAP_GAP } from "./VideoPlayer";
import { SPLASHES, SPLASH_H, SPLASH_W, WALL_H, WALL_W, WAVE_BARS, buildWall, levelAt, waveColor, waveFrame } from "@/lib/doodleWall";

const FRAME_MS = 110;
const IDLE_LEVEL = 0.3;

/** An audio drop shown like a video: a doodle wall unique to the drop with coral splashes, lighting up with the voice,
 *  a thin spiky wave in the middle, the feed's mute switch, tap to pause, the progress line along the bottom. */
export default function AudioStage({ src, seed, envelope, explicit, active, near, muted }: {
  src: string; seed: string; envelope?: string | null; explicit: boolean; active: boolean; near: boolean; muted: boolean;
}) {
  const ref = useRef<HTMLAudioElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const bars = useRef<(HTMLElement | null)[]>([]);
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(0);
  const [buffering, setBuffering] = useState(false);
  const bufTimer = useRef<number | null>(null);
  const wall = useMemo(() => buildWall(seed, explicit), [seed, explicit]);
  const colors = useMemo(() => Array.from({ length: WAVE_BARS }, (_, i) => waveColor(wall, i)), [wall]);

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

  // The light and the wave follow the voice, a few frames a second, without re-rendering React.
  useEffect(() => {
    const paint = (level: number, frame: number) => {
      stage.current?.style.setProperty("--lvl", level.toFixed(3));
      const hs = waveFrame(level, frame);
      bars.current.forEach((el, i) => { if (el) el.style.height = `${(hs[i] * 100).toFixed(1)}%`; });
    };
    if (!playing) { paint(IDLE_LEVEL, 0); return; }
    let raf = 0;
    let last = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (now - last < FRAME_MS) return;
      last = now;
      const time = ref.current?.currentTime ?? 0;
      paint(levelAt(envelope, time), Math.floor(now / FRAME_MS));
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, envelope]);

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

  function seek(clientX: number) {
    const a = ref.current;
    const box = track.current?.getBoundingClientRect();
    if (!a || !box || !a.duration) return;
    a.currentTime = Math.min(1, Math.max(0, (clientX - box.left) / box.width)) * a.duration;
  }

  const progress = dur ? t / dur : 0;

  return (
    <div
      ref={stage}
      className={`astage${playing ? " on" : ""}`}
      style={{ ["--aw-rgb" as string]: wall.rgb, ["--lvl" as string]: IDLE_LEVEL }}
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
      <svg className="awall" viewBox={`0 0 ${WALL_W} ${WALL_H}`} preserveAspectRatio="xMidYMid slice" aria-hidden fill="none" strokeLinecap="round" strokeLinejoin="round">
        {wall.doodles.map((d, i) => (
          <g key={i} opacity={d.o} transform={`translate(${d.x} ${d.y}) scale(${d.s / 24}) rotate(${d.r} 12 12)`}>
            <g
              className={d.twinkle ? "tw" : undefined}
              stroke={d.color}
              fill={d.fill}
              strokeWidth={1.35}
              style={d.twinkle ? { animationDelay: `${-(i % 9) * 0.45}s` } : undefined}
            >
              {d.paths.map((p, k) => <path key={k} d={p} />)}
            </g>
          </g>
        ))}
      </svg>
      <span className="awall-shade" aria-hidden />
      <span className="awall-glow" aria-hidden />
      <svg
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
      <div className="astage-wave" aria-hidden>
        {colors.map((c, i) => (
          <i key={i} ref={(el) => { bars.current[i] = el; }} style={{ background: c, color: c }} />
        ))}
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
          {buffering ? <span className="vp-buffer" aria-hidden /> : null}
        </div>
      ) : null}
    </div>
  );
}
