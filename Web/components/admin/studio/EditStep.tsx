"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Captions, ChevronLeft, ChevronRight, Copy, Gauge, Mic, Music, Pause, Play, Plus, Scissors,
  Smile, Square, Trash2, Type, Wand2,
} from "lucide-react";
import { api, type Sound } from "@/lib/api";
import { FILTERS, SPEEDS, filterCss, fmtTime, showsAt, MAX_CLIP_SECONDS, type OverlaySize, type OverlayStyle } from "@/lib/videoEdit";
import SoundPanel from "./SoundPanel";
import { speechTrack } from "./render";
import { STICKERS, WORD_STICKERS, clipLength, locate, totalLength, uid, type Clip, type Layer, type Studio } from "./model";

type Tool = "text" | "stickers" | "looks" | "speed" | "sound" | "voice" | "captions" | null;
const TOOLS: { id: Exclude<Tool, null>; label: string; icon: React.ReactNode }[] = [
  { id: "text", label: "Text", icon: <Type strokeWidth={2} /> },
  { id: "stickers", label: "Stickers", icon: <Smile strokeWidth={2} /> },
  { id: "looks", label: "Looks", icon: <Wand2 strokeWidth={2} /> },
  { id: "speed", label: "Speed", icon: <Gauge strokeWidth={2} /> },
  { id: "sound", label: "Sound", icon: <Music strokeWidth={2} /> },
  { id: "voice", label: "Voice", icon: <Mic strokeWidth={2} /> },
  { id: "captions", label: "Captions", icon: <Captions strokeWidth={2} /> },
];
const SIZES: [OverlaySize, string][] = [["s", "S"], ["m", "M"], ["l", "L"]];
const STYLES: [OverlayStyle, string][] = [["shadow", "Plain"], ["dark", "Dark"], ["coral", "Coral"], ["light", "Light"]];

type Props = {
  s: Studio;
  set: (fn: (s: Studio) => Studio) => void;
  onAddClips: () => void;
  onError: (m: string) => void;
};

export default function EditStep({ s, set, onAddClips, onError }: Props) {
  const total = totalLength(s.clips);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [ci, setCi] = useState(0);
  const [tool, setTool] = useState<Tool>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [clipSel, setClipSel] = useState<string | null>(s.clips[0]?.id ?? null);
  const [sounds, setSounds] = useState<Sound[]>([]);
  const [recording, setRecording] = useState(false);
  const [captioning, setCaptioning] = useState(false);
  const vid = useRef<HTMLVideoElement>(null);
  const voiceEl = useRef<HTMLAudioElement>(null);
  const soundEl = useRef<HTMLAudioElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const pending = useRef<number | null>(null);
  const tRef = useRef(0);
  const recRef = useRef<MediaRecorder | null>(null);

  const clip = s.clips[Math.min(ci, s.clips.length - 1)];
  const media = s.media.find((m) => m.id === clip?.media);
  const before = s.clips.slice(0, ci).reduce((n, c) => n + clipLength(c), 0);
  const layer = s.layers.find((l) => l.id === sel) || null;
  const selClip = s.clips.find((c) => c.id === clipSel) || null;
  const soundUrl = sounds.find((x) => x.id === s.sound?.id)?.url;

  useEffect(() => { api<{ sounds?: Sound[] }>("/sounds").then((r) => setSounds(r.sounds || [])).catch(() => {}); }, []);

  const seek = useCallback((out: number) => {
    const v = vid.current;
    const at = Math.min(Math.max(0, out), Math.max(0, total - 0.05));
    const loc = locate(s.clips, at);
    tRef.current = at;
    setT(at);
    if (loc.i === ci && v) v.currentTime = loc.fileT;
    else { pending.current = loc.fileT; setCi(loc.i); }
  }, [s.clips, ci, total]);

  // Keep the playhead valid when clips are trimmed, reordered or removed.
  useEffect(() => {
    if (ci >= s.clips.length) setCi(Math.max(0, s.clips.length - 1));
    if (tRef.current > total) seek(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.clips]);

  // The playhead, frame by frame, while playing.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const v = vid.current;
      if (v && clip) {
        const out = before + Math.max(0, v.currentTime - clip.start) / clip.speed;
        tRef.current = out;
        setT(out);
        if (v.currentTime >= clip.end - 0.03) {
          if (ci + 1 < s.clips.length) { pending.current = s.clips[ci + 1].start; setCi(ci + 1); }
          else if (recording) { stopVoice(); }
          else seek(0);
        }
        sync(voiceEl.current, out, s.voice?.volume ?? 1, !recording);
        sync(soundEl.current, out + (s.sound?.start ?? 0), (s.sound?.volume ?? 1) * 0.6, !recording, true);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, ci, clip, before, s.clips, s.voice?.volume, s.sound, recording]);

  useEffect(() => {
    const v = vid.current;
    if (!v) return;
    v.volume = Math.min(1, Math.max(0, s.volume));
    v.muted = recording;
    if (clip) v.playbackRate = clip.speed;
  }, [s.volume, recording, clip]);

  useEffect(() => {
    const v = vid.current;
    if (!v) return;
    if (playing) v.play().catch(() => setPlaying(false));
    else { v.pause(); voiceEl.current?.pause(); soundEl.current?.pause(); }
  }, [playing]);

  function sync(a: HTMLAudioElement | null, want: number, volume: number, on: boolean, loop = false) {
    if (!a) return;
    a.volume = Math.min(1, Math.max(0, volume));
    const len = a.duration || Infinity;
    const at = loop && Number.isFinite(len) ? want % len : want;
    if (!on || at >= len) { if (!a.paused) a.pause(); return; }
    if (Math.abs(a.currentTime - at) > 0.3) a.currentTime = at;
    if (a.paused) a.play().catch(() => {});
  }

  const update = (id: string, patch: Partial<Layer>) => set((x) => ({ ...x, layers: x.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));
  const updateClip = (id: string, patch: Partial<Clip>) => set((x) => ({ ...x, clips: x.clips.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));

  function addLayer(l: Omit<Layer, "id">) {
    const id = uid();
    set((x) => ({ ...x, layers: [...x.layers, { ...l, id }] }));
    setSel(id);
    setTool(null);
  }

  const plainCount = s.layers.filter((l) => l.kind !== "caption").length;
  function addText() {
    if (plainCount >= 10) return onError("Up to 10 texts and stickers fit on one video.");
    addLayer({ text: "", x: 0.5, y: 0.4, size: "m", style: "dark", kind: "text" });
  }
  function addSticker(text: string, word: boolean) {
    if (plainCount >= 10) return onError("Up to 10 texts and stickers fit on one video.");
    addLayer({ text, x: 0.5, y: 0.3, size: "m", style: word ? "coral" : "shadow", kind: "sticker", rot: word ? -6 : 0 });
  }

  // Drag a layer around the frame.
  function grab(e: React.PointerEvent, id: string) {
    e.stopPropagation();
    setSel(id);
    const box = stage.current?.getBoundingClientRect();
    if (!box) return;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => update(id, {
      x: Math.min(0.97, Math.max(0.03, (ev.clientX - box.left) / box.width)),
      y: Math.min(0.97, Math.max(0.03, (ev.clientY - box.top) / box.height)),
    });
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  }

  // Drag a layer's time bar: either edge, or the whole bar.
  function grabBar(e: React.PointerEvent, l: Layer, edge: "at" | "until" | "both") {
    e.stopPropagation();
    setSel(l.id);
    const row = (e.currentTarget as HTMLElement).closest(".st-row") as HTMLElement | null;
    if (!row || !total) return;
    const box = row.getBoundingClientRect();
    const x0 = e.clientX;
    const a0 = l.at ?? 0;
    const u0 = l.until ?? total;
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const d = ((ev.clientX - x0) / box.width) * total;
      if (edge === "at") update(l.id, { at: Math.min(Math.max(0, a0 + d), u0 - 0.3) });
      else if (edge === "until") update(l.id, { until: Math.max(Math.min(total, u0 + d), a0 + 0.3) });
      else {
        const len = u0 - a0;
        const at = Math.min(Math.max(0, a0 + d), total - len);
        update(l.id, { at, until: at + len });
      }
    };
    const up = () => { target.removeEventListener("pointermove", move); target.removeEventListener("pointerup", up); };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
  }

  function scrub(e: React.PointerEvent) {
    const el = e.currentTarget as HTMLElement;
    const box = el.getBoundingClientRect();
    const go = (x: number) => seek(((x - box.left) / box.width) * total);
    setPlaying(false);
    go(e.clientX);
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => go(ev.clientX);
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  }

  function split() {
    const loc = locate(s.clips, t);
    const c = s.clips[loc.i];
    if (!c || loc.fileT - c.start < 0.3 || c.end - loc.fileT < 0.3) return onError("Move the playhead inside a clip to split it.");
    const b: Clip = { ...c, id: uid(), start: loc.fileT };
    set((x) => ({ ...x, clips: x.clips.flatMap((y) => (y.id === c.id ? [{ ...y, end: loc.fileT }, b] : [y])) }));
    setClipSel(b.id);
  }

  function moveClip(id: string, dir: -1 | 1) {
    set((x) => {
      const i = x.clips.findIndex((c) => c.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= x.clips.length) return x;
      const clips = [...x.clips];
      [clips[i], clips[j]] = [clips[j], clips[i]];
      return { ...x, clips };
    });
  }

  function removeClip(id: string) {
    if (s.clips.length === 1) return onError("A video needs at least one clip.");
    set((x) => ({ ...x, clips: x.clips.filter((c) => c.id !== id) }));
    setClipSel(null);
  }

  async function startVoice() {
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true } });
      const r = new MediaRecorder(mic);
      const chunks: Blob[] = [];
      r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      r.onstop = () => {
        mic.getTracks().forEach((x) => x.stop());
        const file = new Blob(chunks, { type: (r.mimeType || "audio/webm").split(";")[0] });
        set((x) => ({ ...x, voice: { url: URL.createObjectURL(file), file, volume: 1, seconds: tRef.current } }));
      };
      recRef.current = r;
      seek(0);
      r.start(250);
      setRecording(true);
      setPlaying(true);
    } catch {
      onError("Allow the microphone to record a voiceover.");
    }
  }
  function stopVoice() {
    if (recRef.current?.state === "recording") recRef.current.stop();
    setRecording(false);
    setPlaying(false);
  }

  async function autoCaptions() {
    setCaptioning(true);
    setPlaying(false);
    try {
      const audio = await speechTrack(s.clips, s.media);
      const form = new FormData();
      form.append("file", audio, "speech.mp3");
      const r = await api<{ lines: { text: string; at: number; until: number }[] }>("/admin/studio/captions", { body: form });
      if (!r.lines.length) return onError("No speech found to caption.");
      set((x) => ({
        ...x,
        layers: [
          ...x.layers.filter((l) => l.kind !== "caption"),
          ...r.lines.slice(0, 150).map((c) => ({ id: uid(), text: c.text.slice(0, 80), at: c.at, until: Math.min(c.until, total), x: 0.5, y: 0.74, size: "m" as const, style: "shadow" as const, kind: "caption" as const })),
        ],
      }));
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setCaptioning(false);
    }
  }

  const captions = s.layers.filter((l) => l.kind === "caption");
  const plain = s.layers.filter((l) => l.kind !== "caption");
  const visible = s.layers.filter((l) => showsAt(l, t));
  const over = total > MAX_CLIP_SECONDS + 0.5;

  const panel = tool;

  if (s.format === "photo") return null;

  return (
    <div className="st-edit">
      <div className="st-stage-wrap">
        <div className="st-stage" ref={stage} onPointerDown={() => setSel(null)}>
          {media ? (
            <video
              ref={vid}
              src={media.url}
              playsInline
              preload="auto"
              style={{ filter: filterCss(s.filter), objectFit: media.w && media.h && media.w / media.h >= 0.7 ? "contain" : "cover" }}
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                v.playbackRate = clip.speed;
                v.currentTime = pending.current ?? clip.start;
                pending.current = null;
                if (playing) v.play().catch(() => {});
              }}
              onClick={() => setPlaying((p) => !p)}
            />
          ) : null}
          <div className="st-handles">
            {visible.map((l) => (
              <span
                key={l.id}
                className={`st-handle${l.id === sel ? " on" : ""}`}
                style={{ left: `${l.x * 100}%`, top: `${l.y * 100}%`, transform: `translate(-50%, -50%) rotate(${l.rot || 0}deg) scale(${l.scale || 1})` }}
                onPointerDown={(e) => grab(e, l.id)}
                aria-label={`Move ${l.text || "text"}`}
              >
                <i className={`vo vo-${l.size} vo-${l.style}${l.kind ? ` vo-k-${l.kind}` : ""}`}>{l.text || "Type here"}</i>
              </span>
            ))}
          </div>
          {s.voice && !recording ? <audio ref={voiceEl} src={s.voice.url} preload="auto" /> : null}
          {soundUrl ? <audio ref={soundEl} src={soundUrl} preload="auto" /> : null}
          {recording ? <span className="st-rec">Recording voice</span> : null}
          <button type="button" className="st-play" onClick={() => setPlaying((p) => !p)} aria-label={playing ? "Pause" : "Play"}>
            {playing ? <Pause size={20} strokeWidth={2} /> : <Play size={20} strokeWidth={2} />}
          </button>
        </div>
        <nav className="st-rail" aria-label="Edit tools">
          {TOOLS.map((x) => (
            <button key={x.id} type="button" className={panel === x.id ? "on" : ""} onClick={() => { setTool(tool === x.id ? null : x.id); setSel(null); if (x.id === "text") addText(); }}>
              {x.icon}<span>{x.label}</span>
            </button>
          ))}
        </nav>
      </div>

      <div className="st-panel">
        {layer ? (
          <div className="st-inspect">
            <textarea autoFocus value={layer.text} maxLength={80} rows={2} placeholder={layer.kind === "sticker" ? "Sticker" : "Type here"} onChange={(e) => update(layer.id, { text: e.target.value })} aria-label="Text" />
            <div className="st-seg-row">
              <div className="st-seg" role="group" aria-label="Size">{SIZES.map(([k, l]) => <button key={k} type="button" className={layer.size === k ? "on" : ""} onClick={() => update(layer.id, { size: k })}>{l}</button>)}</div>
              <div className="st-seg" role="group" aria-label="Style">{STYLES.map(([k, l]) => <button key={k} type="button" className={layer.style === k ? "on" : ""} onClick={() => update(layer.id, { style: k })}>{l}</button>)}</div>
            </div>
            {layer.kind !== "caption" ? (
              <div className="st-seg-row">
                <label className="st-range"><span>Turn {Math.round(layer.rot || 0)}°</span><input type="range" min={-45} max={45} value={layer.rot || 0} onChange={(e) => update(layer.id, { rot: Number(e.target.value) })} /></label>
                <label className="st-range"><span>Size {Math.round((layer.scale || 1) * 100)}%</span><input type="range" min={0.5} max={2.5} step={0.05} value={layer.scale || 1} onChange={(e) => update(layer.id, { scale: Number(e.target.value) })} /></label>
              </div>
            ) : null}
            <div className="st-seg-row">
              <span className="st-time">{layer.at == null && layer.until == null ? "Whole video" : `${fmtTime(layer.at ?? 0)} – ${fmtTime(layer.until ?? total)}`}</span>
              <button type="button" className="st-chip" onClick={() => update(layer.id, { at: Math.min(t, (layer.until ?? total) - 0.3) })}>Starts here</button>
              <button type="button" className="st-chip" onClick={() => update(layer.id, { until: Math.max(t, (layer.at ?? 0) + 0.3) })}>Ends here</button>
              {layer.at != null || layer.until != null ? <button type="button" className="st-chip" onClick={() => update(layer.id, { at: undefined, until: undefined })}>Whole video</button> : null}
              <span className="st-grow" />
              {layer.kind !== "caption" ? <button type="button" className="st-mini" aria-label="Duplicate" onClick={() => addLayer({ ...layer, x: Math.min(0.9, layer.x + 0.05), y: Math.min(0.9, layer.y + 0.05) })}><Copy size={16} strokeWidth={2} /></button> : null}
              <button type="button" className="st-mini" aria-label="Delete" onClick={() => { set((x) => ({ ...x, layers: x.layers.filter((l) => l.id !== layer.id) })); setSel(null); }}><Trash2 size={16} strokeWidth={2} /></button>
            </div>
          </div>
        ) : panel === "stickers" ? (
          <div className="st-stickers">
            {STICKERS.map((e) => <button key={e} type="button" onClick={() => addSticker(e, false)} aria-label={`Sticker ${e}`}>{e}</button>)}
            {WORD_STICKERS.map((w) => <button key={w} type="button" className="word" onClick={() => addSticker(w, true)}>{w}</button>)}
          </div>
        ) : panel === "looks" ? (
          <div className="st-looks">
            {FILTERS.map((f) => (
              <button key={f.id} type="button" className={s.filter === f.id ? "on" : ""} onClick={() => set((x) => ({ ...x, filter: f.id }))}>
                <i style={{ filter: f.css }} aria-hidden />{f.label}
              </button>
            ))}
          </div>
        ) : panel === "speed" ? (
          <div className="st-block">
            <p className="st-hint">{s.clips.length > 1 ? "Speed for the selected clip." : "Speed for the video."}</p>
            <div className="st-seg wide" role="group" aria-label="Speed">
              {SPEEDS.map((v) => (
                <button key={v} type="button" className={(selClip || s.clips[0])?.speed === v ? "on" : ""} onClick={() => updateClip((selClip || s.clips[0]).id, { speed: v })}>{v}x</button>
              ))}
            </div>
          </div>
        ) : panel === "sound" ? (
          <div className="st-block">
            <label className="st-range"><span>Video&apos;s own sound {Math.round(s.volume * 100)}%</span><input type="range" min={0} max={1} step={0.05} value={s.volume} onChange={(e) => set((x) => ({ ...x, volume: Number(e.target.value) }))} /></label>
            <SoundPanel text={s.text} value={s.sound} onChange={(v) => set((x) => ({ ...x, sound: v }))} audition={false} />
          </div>
        ) : panel === "voice" ? (
          <div className="st-block">
            {recording ? (
              <button type="button" className="st-btn primary" onClick={stopVoice}><Square size={16} strokeWidth={2} /> Stop</button>
            ) : (
              <button type="button" className="st-btn primary" onClick={startVoice}><Mic size={16} strokeWidth={2} /> {s.voice ? "Record again" : "Record voiceover"}</button>
            )}
            <p className="st-hint">It plays the video from the start while you talk. Headphones keep the video&apos;s sound out of it.</p>
            {s.voice && !recording ? (
              <>
                <label className="st-range"><span>Voiceover {Math.round(s.voice.volume * 100)}%</span><input type="range" min={0} max={1} step={0.05} value={s.voice.volume} onChange={(e) => set((x) => ({ ...x, voice: x.voice ? { ...x.voice, volume: Number(e.target.value) } : null }))} /></label>
                <label className="st-range"><span>Video&apos;s own sound {Math.round(s.volume * 100)}%</span><input type="range" min={0} max={1} step={0.05} value={s.volume} onChange={(e) => set((x) => ({ ...x, volume: Number(e.target.value) }))} /></label>
                <button type="button" className="st-btn" onClick={() => set((x) => ({ ...x, voice: null }))}><Trash2 size={16} strokeWidth={2} /> Remove voiceover</button>
              </>
            ) : null}
          </div>
        ) : panel === "captions" ? (
          <div className="st-block">
            <button type="button" className="st-btn primary" disabled={captioning} onClick={autoCaptions}>
              <Captions size={16} strokeWidth={2} /> {captioning ? "Listening…" : captions.length ? "Caption again" : "Auto-captions"}
            </button>
            {captions.length ? (
              <ul className="st-caps">
                {captions.map((c) => (
                  <li key={c.id}>
                    <button type="button" onClick={() => { seek(c.at ?? 0); setSel(c.id); }}>{fmtTime(c.at ?? 0)}</button>
                    <input value={c.text} maxLength={80} onChange={(e) => update(c.id, { text: e.target.value })} aria-label={`Caption at ${fmtTime(c.at ?? 0)}`} />
                  </li>
                ))}
              </ul>
            ) : <p className="st-hint">Turns what&apos;s said into timed captions you can edit.</p>}
          </div>
        ) : selClip ? (
          <div className="st-block">
            <div className="st-seg-row">
              <b className="st-time">Clip {s.clips.indexOf(selClip) + 1} · {fmtTime(clipLength(selClip))}</b>
              <span className="st-grow" />
              <button type="button" className="st-mini" aria-label="Move clip left" onClick={() => moveClip(selClip.id, -1)}><ChevronLeft size={16} strokeWidth={2} /></button>
              <button type="button" className="st-mini" aria-label="Move clip right" onClick={() => moveClip(selClip.id, 1)}><ChevronRight size={16} strokeWidth={2} /></button>
              <button type="button" className="st-mini" aria-label="Split at playhead" onClick={split}><Scissors size={16} strokeWidth={2} /></button>
              <button type="button" className="st-mini" aria-label="Delete clip" onClick={() => removeClip(selClip.id)}><Trash2 size={16} strokeWidth={2} /></button>
            </div>
            <TrimBar clip={selClip} duration={s.media.find((m) => m.id === selClip.media)?.duration || selClip.end} onChange={(p) => updateClip(selClip.id, p)} />
          </div>
        ) : <p className="st-hint">Pick a tool, or tap a clip below to trim it.</p>}
      </div>

      <div className="st-timeline">
        <div className="st-tl-head">
          <button type="button" className="st-mini" onClick={() => setPlaying((p) => !p)} aria-label={playing ? "Pause" : "Play"}>{playing ? <Pause size={16} strokeWidth={2} /> : <Play size={16} strokeWidth={2} />}</button>
          <span className={`st-time${over ? " bad" : ""}`}>{fmtTime(t)} / {fmtTime(total)}{over ? " · trim to 3:00" : ""}</span>
          <span className="st-grow" />
          <button type="button" className="st-chip" onClick={split}><Scissors size={14} strokeWidth={2} /> Split</button>
          <button type="button" className="st-chip" onClick={onAddClips}><Plus size={14} strokeWidth={2} /> Clip</button>
        </div>
        <div className="st-tracks" onPointerDown={scrub}>
          <div className="st-row st-clips">
            {s.clips.map((c, i) => {
              const m = s.media.find((x) => x.id === c.media);
              return (
                <button
                  key={c.id}
                  type="button"
                  className={`st-clip${clipSel === c.id ? " on" : ""}`}
                  style={{ flexGrow: clipLength(c) }}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => { setClipSel(c.id); setTool(null); setSel(null); seek(s.clips.slice(0, i).reduce((n, x) => n + clipLength(x), 0)); }}
                  aria-label={`Clip ${i + 1}`}
                >
                  {m ? <video src={`${m.url}#t=${Math.max(0.1, c.start)}`} muted playsInline preload="metadata" /> : null}
                  {c.speed !== 1 ? <em>{c.speed}x</em> : null}
                </button>
              );
            })}
          </div>
          {plain.map((l) => <Bar key={l.id} l={l} total={total} on={sel === l.id} grab={grabBar} />)}
          {captions.length ? (
            <div className="st-row st-caprow">
              {captions.map((l) => (
                <span key={l.id} className={sel === l.id ? "on" : ""} style={{ left: `${((l.at ?? 0) / total) * 100}%`, width: `${(((l.until ?? total) - (l.at ?? 0)) / total) * 100}%` }}
                  onPointerDown={(e) => { e.stopPropagation(); setSel(l.id); }} />
              ))}
            </div>
          ) : null}
          {s.voice ? <div className="st-row st-voicerow"><span style={{ width: `${Math.min(100, (s.voice.seconds / total) * 100)}%` }}><Mic size={12} strokeWidth={2} /> Voiceover</span></div> : null}
          <i className="st-playhead" style={{ left: `${total ? (t / total) * 100 : 0}%` }} aria-hidden />
        </div>
      </div>
    </div>
  );
}

function Bar({ l, total, on, grab }: { l: Layer; total: number; on: boolean; grab: (e: React.PointerEvent, l: Layer, edge: "at" | "until" | "both") => void }) {
  const at = l.at ?? 0;
  const until = l.until ?? total;
  return (
    <div className="st-row">
      <span className={`st-bar${on ? " on" : ""}${l.kind === "sticker" ? " stk" : ""}`} style={{ left: `${(at / total) * 100}%`, width: `${((until - at) / total) * 100}%` }} onPointerDown={(e) => grab(e, l, "both")}>
        <i className="l" onPointerDown={(e) => grab(e, l, "at")} />
        <span>{l.text || "Text"}</span>
        <i className="r" onPointerDown={(e) => grab(e, l, "until")} />
      </span>
    </div>
  );
}

function TrimBar({ clip, duration, onChange }: { clip: Clip; duration: number; onChange: (p: Partial<Clip>) => void }) {
  const d = Math.max(duration, clip.end);
  return (
    <div className="st-trim">
      <label className="st-range"><span>Starts at {fmtTime(clip.start)}</span>
        <input type="range" min={0} max={d} step={0.05} value={clip.start} onChange={(e) => onChange({ start: Math.min(Number(e.target.value), clip.end - 0.5) })} />
      </label>
      <label className="st-range"><span>Ends at {fmtTime(clip.end)}</span>
        <input type="range" min={0} max={d} step={0.05} value={clip.end} onChange={(e) => onChange({ end: Math.max(Number(e.target.value), clip.start + 0.5) })} />
      </label>
    </div>
  );
}
