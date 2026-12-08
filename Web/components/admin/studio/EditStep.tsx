"use client";
import { useEffect, useRef, useState } from "react";
import { Captions, Copy, Music, Pause, Play, Sticker, Trash2, Type } from "lucide-react";
import { api, type Sound } from "@/lib/api";
import { fmtTime, showsAt, MAX_CLIP_SECONDS, type OverlaySize, type OverlayStyle } from "@/lib/videoEdit";
import SoundPanel from "./SoundPanel";
import { speechTrack } from "./render";
import { WORD_STICKERS, clipLength, mediaOf, uid, type Layer, type Studio } from "./model";

type Tool = "stickers" | "sound" | "captions" | null;
const SIZES: [OverlaySize, string][] = [["s", "S"], ["m", "M"], ["l", "L"]];
const STYLES: [OverlayStyle, string][] = [["shadow", "Plain"], ["dark", "Dark"], ["coral", "Coral"], ["light", "Light"]];
const MIN_LEN = 1;

type Props = { s: Studio; set: (fn: (s: Studio) => Studio) => void; onError: (m: string) => void };

// Trim, hook text, word stickers, captions and the sound. Joining clips, filters and speed belong in
// the editor the video was made in.
export default function EditStep({ s, set, onError }: Props) {
  const clip = s.clip!;
  const media = mediaOf(s, clip.media)!;
  const len = clipLength(clip);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [tool, setTool] = useState<Tool>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [sounds, setSounds] = useState<Sound[]>([]);
  const [captioning, setCaptioning] = useState(false);
  const vid = useRef<HTMLVideoElement>(null);
  const soundEl = useRef<HTMLAudioElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const layer = s.layers.find((l) => l.id === sel) || null;
  const soundUrl = sounds.find((x) => x.id === s.sound?.id)?.url;

  useEffect(() => { api<{ sounds?: Sound[] }>("/sounds").then((r) => setSounds(r.sounds || [])).catch(() => {}); }, []);

  const seek = (at: number) => {
    const to = Math.min(Math.max(0, at), Math.max(0, len - 0.05));
    setT(to);
    if (vid.current) vid.current.currentTime = clip.start + to;
  };

  // Keep the playhead inside the window when it's trimmed.
  useEffect(() => { if (t > len) seek(0); }, [clip.start, clip.end]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const v = vid.current;
    if (!v) return;
    v.volume = Math.min(1, Math.max(0, s.volume));
    if (playing) v.play().catch(() => setPlaying(false));
    else { v.pause(); soundEl.current?.pause(); }
  }, [playing, s.volume]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const v = vid.current;
      if (v) {
        const out = Math.max(0, v.currentTime - clip.start);
        setT(out);
        if (v.currentTime >= clip.end - 0.03) seek(0);
        const a = soundEl.current;
        if (a) {
          a.volume = Math.min(1, (s.sound?.volume ?? 1) * 0.6);
          const want = out + (s.sound?.start ?? 0);
          const at = Number.isFinite(a.duration) && a.duration ? want % a.duration : want;
          if (Math.abs(a.currentTime - at) > 0.3) a.currentTime = at;
          if (a.paused) a.play().catch(() => {});
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, clip.start, clip.end, s.sound]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (id: string, patch: Partial<Layer>) => set((x) => ({ ...x, layers: x.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));
  const plainCount = s.layers.filter((l) => l.kind !== "caption").length;

  function addLayer(l: Omit<Layer, "id">) {
    if (plainCount >= 10) return onError("Up to 10 texts and stickers fit on one video.");
    const id = uid();
    set((x) => ({ ...x, layers: [...x.layers, { ...l, id }] }));
    setSel(id);
    setTool(null);
  }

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

  // Drag on a track: `fn` gets the pointer as a 0–1 share of the track's width.
  function drag(e: React.PointerEvent, fn: (frac: number) => void) {
    e.stopPropagation();
    const row = (e.currentTarget as HTMLElement).closest("[data-track]") as HTMLElement | null;
    if (!row) return;
    const box = row.getBoundingClientRect();
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    setPlaying(false);
    const go = (x: number) => fn(Math.min(1, Math.max(0, (x - box.left) / box.width)));
    go(e.clientX);
    const move = (ev: PointerEvent) => go(ev.clientX);
    const up = () => { target.removeEventListener("pointermove", move); target.removeEventListener("pointerup", up); };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
  }

  const dur = media.duration || clip.end;
  const trimStart = (f: number) => set((x) => ({ ...x, clip: { ...clip, start: Math.min(f * dur, clip.end - MIN_LEN) } }));
  const trimEnd = (f: number) => set((x) => ({ ...x, clip: { ...clip, end: Math.max(f * dur, clip.start + MIN_LEN) } }));

  function barDrag(e: React.PointerEvent, l: Layer, edge: "at" | "until" | "both") {
    e.stopPropagation();
    setSel(l.id);
    const a0 = l.at ?? 0;
    const u0 = l.until ?? len;
    const x0 = e.clientX;
    const row = (e.currentTarget as HTMLElement).closest("[data-track]") as HTMLElement | null;
    if (!row || !len) return;
    const w = row.getBoundingClientRect().width;
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const d = ((ev.clientX - x0) / w) * len;
      if (edge === "at") update(l.id, { at: Math.min(Math.max(0, a0 + d), u0 - 0.3) });
      else if (edge === "until") update(l.id, { until: Math.max(Math.min(len, u0 + d), a0 + 0.3) });
      else { const span = u0 - a0; const at = Math.min(Math.max(0, a0 + d), len - span); update(l.id, { at, until: at + span }); }
    };
    const up = () => { target.removeEventListener("pointermove", move); target.removeEventListener("pointerup", up); };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
  }

  async function autoCaptions() {
    setCaptioning(true);
    setPlaying(false);
    try {
      const form = new FormData();
      form.append("file", await speechTrack(clip, media), "speech.mp3");
      const r = await api<{ lines: { text: string; at: number; until: number }[] }>("/admin/studio/captions", { body: form });
      if (!r.lines.length) return onError("No speech found to caption.");
      set((x) => ({
        ...x,
        layers: [
          ...x.layers.filter((l) => l.kind !== "caption"),
          ...r.lines.slice(0, 150).map((c) => ({ id: uid(), text: c.text.slice(0, 80), at: c.at, until: Math.min(c.until, len), x: 0.5, y: 0.74, size: "m" as const, style: "shadow" as const, kind: "caption" as const })),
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
  const over = len > MAX_CLIP_SECONDS + 0.5;
  const pct = (v: number, of: number) => `${of ? Math.min(100, Math.max(0, (v / of) * 100)) : 0}%`;

  return (
    <div className="st-edit">
      <div className="st-stage-wrap">
        <div className="st-stage" ref={stage} onPointerDown={() => setSel(null)}>
          <video
            ref={vid}
            src={media.url}
            playsInline
            preload="auto"
            style={{ objectFit: media.w && media.h && media.w / media.h >= 0.7 ? "contain" : "cover" }}
            onLoadedMetadata={(e) => { e.currentTarget.currentTime = clip.start; }}
            onClick={() => setPlaying((p) => !p)}
          />
          <div className="st-handles">
            {visible.map((l) => (
              <span key={l.id} className={`st-handle${l.id === sel ? " on" : ""}`} style={{ left: `${l.x * 100}%`, top: `${l.y * 100}%` }}
                onPointerDown={(e) => grab(e, l.id)} aria-label={`Move ${l.text || "text"}`}>
                <i className={`vo vo-${l.size} vo-${l.style}${l.kind ? ` vo-k-${l.kind}` : ""}`}>{l.text || "Type here"}</i>
              </span>
            ))}
          </div>
          {soundUrl ? <audio ref={soundEl} src={soundUrl} preload="auto" /> : null}
          <button type="button" className="st-play" onClick={() => setPlaying((p) => !p)} aria-label={playing ? "Pause" : "Play"}>
            {playing ? <Pause size={20} strokeWidth={2} /> : <Play size={20} strokeWidth={2} />}
          </button>
        </div>
        <nav className="st-rail" aria-label="Edit tools">
          <button type="button" onClick={() => addLayer({ text: "", x: 0.5, y: 0.4, size: "m", style: "dark", kind: "text" })}><Type strokeWidth={2} /><span>Text</span></button>
          <button type="button" className={tool === "stickers" ? "on" : ""} onClick={() => { setSel(null); setTool(tool === "stickers" ? null : "stickers"); }}><Sticker strokeWidth={2} /><span>Stickers</span></button>
          <button type="button" className={tool === "captions" ? "on" : ""} onClick={() => { setSel(null); setTool(tool === "captions" ? null : "captions"); }}><Captions strokeWidth={2} /><span>Captions</span></button>
          <button type="button" className={tool === "sound" ? "on" : ""} onClick={() => { setSel(null); setTool(tool === "sound" ? null : "sound"); }}><Music strokeWidth={2} /><span>Sound</span></button>
        </nav>
      </div>

      <div className="st-panel">
        {layer ? (
          <div className="st-inspect">
            <textarea autoFocus value={layer.text} maxLength={80} rows={2} placeholder="Type here" onChange={(e) => update(layer.id, { text: e.target.value })} aria-label="Text" />
            <div className="st-seg-row">
              <div className="st-seg" role="group" aria-label="Size">{SIZES.map(([k, l]) => <button key={k} type="button" className={layer.size === k ? "on" : ""} onClick={() => update(layer.id, { size: k })}>{l}</button>)}</div>
              <div className="st-seg" role="group" aria-label="Style">{STYLES.map(([k, l]) => <button key={k} type="button" className={layer.style === k ? "on" : ""} onClick={() => update(layer.id, { style: k })}>{l}</button>)}</div>
            </div>
            <div className="st-seg-row">
              <span className="st-time">{layer.at == null && layer.until == null ? "Whole video" : `${fmtTime(layer.at ?? 0)} – ${fmtTime(layer.until ?? len)}`}</span>
              <button type="button" className="st-chip" onClick={() => update(layer.id, { at: Math.min(t, (layer.until ?? len) - 0.3) })}>Starts here</button>
              <button type="button" className="st-chip" onClick={() => update(layer.id, { until: Math.max(t, (layer.at ?? 0) + 0.3) })}>Ends here</button>
              {layer.at != null || layer.until != null ? <button type="button" className="st-chip" onClick={() => update(layer.id, { at: undefined, until: undefined })}>Whole video</button> : null}
              <span className="st-grow" />
              {layer.kind !== "caption" ? <button type="button" className="st-mini" aria-label="Duplicate" onClick={() => addLayer({ ...layer, x: Math.min(0.9, layer.x + 0.05), y: Math.min(0.9, layer.y + 0.05) })}><Copy size={16} strokeWidth={2} /></button> : null}
              <button type="button" className="st-mini" aria-label="Delete" onClick={() => { set((x) => ({ ...x, layers: x.layers.filter((l) => l.id !== layer.id) })); setSel(null); }}><Trash2 size={16} strokeWidth={2} /></button>
            </div>
          </div>
        ) : tool === "stickers" ? (
          <div className="st-stickers">
            {WORD_STICKERS.map((w) => <button key={w} type="button" className="word" onClick={() => addLayer({ text: w, x: 0.5, y: 0.3, size: "m", style: "coral", kind: "sticker" })}>{w}</button>)}
          </div>
        ) : tool === "sound" ? (
          <div className="st-block">
            <label className="st-range"><span>Video&apos;s own sound {Math.round(s.volume * 100)}%</span><input type="range" min={0} max={1} step={0.05} value={s.volume} onChange={(e) => set((x) => ({ ...x, volume: Number(e.target.value) }))} /></label>
            <SoundPanel text={s.text} value={s.sound} onChange={(v) => set((x) => ({ ...x, sound: v }))} audition={false} />
          </div>
        ) : tool === "captions" ? (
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
            ) : <p className="st-hint">Turns what&apos;s said into timed captions you can edit. Most people watch with the sound off.</p>}
          </div>
        ) : <p className="st-hint">Drag the coral handles below to trim. Add a hook line with Text.</p>}
      </div>

      <div className="st-timeline">
        <div className="st-tl-head">
          <button type="button" className="st-mini" onClick={() => setPlaying((p) => !p)} aria-label={playing ? "Pause" : "Play"}>{playing ? <Pause size={16} strokeWidth={2} /> : <Play size={16} strokeWidth={2} />}</button>
          <span className={`st-time${over ? " bad" : ""}`}>{fmtTime(t)} / {fmtTime(len)}{over ? " · trim to 3:00" : ""}</span>
        </div>
        <div className="st-trimbar" data-track onPointerDown={(e) => drag(e, (f) => seek(f * dur - clip.start))}>
          <video src={`${media.url}#t=0.1`} muted playsInline preload="metadata" aria-hidden />
          <span className="st-trim-out" style={{ left: 0, width: pct(clip.start, dur) }} />
          <span className="st-trim-out" style={{ right: 0, width: pct(dur - clip.end, dur) }} />
          <span className="st-trim-win" style={{ left: pct(clip.start, dur), width: pct(len, dur) }}>
            <i className="l" onPointerDown={(e) => drag(e, trimStart)} aria-label="Trim start" role="slider" aria-valuenow={Math.round(clip.start)} />
            <i className="r" onPointerDown={(e) => drag(e, trimEnd)} aria-label="Trim end" role="slider" aria-valuenow={Math.round(clip.end)} />
          </span>
          <i className="st-playhead" style={{ left: pct(clip.start + t, dur) }} aria-hidden />
        </div>
        {plain.length || captions.length ? (
          <div className="st-tracks" data-track onPointerDown={(e) => drag(e, (f) => seek(f * len))}>
            {plain.map((l) => (
              <div key={l.id} className="st-row">
                <span className={`st-bar${sel === l.id ? " on" : ""}${l.kind === "sticker" ? " stk" : ""}`} style={{ left: pct(l.at ?? 0, len), width: pct((l.until ?? len) - (l.at ?? 0), len) }} onPointerDown={(e) => barDrag(e, l, "both")}>
                  <i className="l" onPointerDown={(e) => barDrag(e, l, "at")} />
                  <span>{l.text || "Text"}</span>
                  <i className="r" onPointerDown={(e) => barDrag(e, l, "until")} />
                </span>
              </div>
            ))}
            {captions.length ? (
              <div className="st-row st-caprow">
                {captions.map((l) => <span key={l.id} className={sel === l.id ? "on" : ""} style={{ left: pct(l.at ?? 0, len), width: pct((l.until ?? len) - (l.at ?? 0), len) }} onPointerDown={(e) => { e.stopPropagation(); setSel(l.id); }} />)}
              </div>
            ) : null}
            <i className="st-playhead" style={{ left: pct(t, len) }} aria-hidden />
          </div>
        ) : null}
      </div>
    </div>
  );
}
