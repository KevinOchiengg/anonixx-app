"use client";
// The track behind a drop: matched to the words as they're typed, swappable, or none.
import { useEffect, useRef, useState } from "react";
import { Check, Music, Pause, Play, VolumeX } from "lucide-react";
import { api } from "@/lib/api";

export type SoundChoice = { id: string; off: boolean; auto: boolean };
type Sound = { id: string; title: string; url: string };

export const NO_CHOICE: SoundChoice = { id: "", off: false, auto: true };
const MATCH_AFTER_MS = 900;
const MIN_CHARS = 12;

/** The drop fields for a choice: the track, flagged when it was the automatic pick, or none. */
export function soundFields(c: SoundChoice) {
  if (c.off) return { sound_off: true };
  return c.id ? { sound_id: c.id, sound_auto: c.auto } : {};
}

export default function SoundPick({ text, kind, value, onChange }: {
  text: string; kind: "confession" | "hookup"; value: SoundChoice; onChange: (c: SoundChoice) => void;
}) {
  const [picks, setPicks] = useState<Sound[]>([]);
  const [library, setLibrary] = useState<Sound[] | null>(null);
  const [open, setOpen] = useState(false);
  const [playing, setPlaying] = useState("");
  const audio = useRef<HTMLAudioElement | null>(null);
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };

  const body = text.trim();
  useEffect(() => {
    if (body.length < MIN_CHARS) return;
    const t = window.setTimeout(() => {
      api<{ sounds: Sound[] }>("/sounds/match", { body: { text: body, kind } })
        .then(({ sounds }) => {
          setPicks(sounds);
          const { value: v, onChange: set } = latest.current;
          if (v.auto && !v.off) set({ id: sounds[0]?.id || "", off: false, auto: true });
        })
        .catch(() => {});
    }, MATCH_AFTER_MS);
    return () => window.clearTimeout(t);
  }, [body, kind]);

  useEffect(() => {
    if (!open || library) return;
    api<{ sounds: Sound[] }>("/sounds").then((r) => setLibrary(r.sounds)).catch(() => setLibrary([]));
  }, [open, library]);

  useEffect(() => () => audio.current?.pause(), []);

  const all = [...picks, ...(library || []).filter((s) => !picks.some((p) => p.id === s.id))];
  const current = all.find((s) => s.id === value.id) || null;

  function listen(s: Sound) {
    audio.current?.pause();
    if (playing === s.id) { setPlaying(""); return; }
    const a = new Audio(s.url);
    a.volume = 0.6;
    a.onended = () => setPlaying("");
    audio.current = a;
    a.play().then(() => setPlaying(s.id)).catch(() => setPlaying(""));
  }

  function choose(c: SoundChoice) {
    onChange(c);
    setOpen(false);
  }

  if (!current && !value.off && !picks.length) return null;

  return (
    <div className="snd">
      <div className="snd-now">
        <span className="snd-ico" aria-hidden>{value.off ? <VolumeX size={16} strokeWidth={2} /> : <Music size={16} strokeWidth={2} />}</span>
        <span className="snd-title">{value.off ? "No sound" : current?.title || "Picking a sound…"}</span>
        {current && !value.off ? (
          <button type="button" className="snd-play" onClick={() => listen(current)} aria-label={playing === current.id ? "Stop" : "Listen"}>
            {playing === current.id ? <Pause size={15} strokeWidth={2} /> : <Play size={15} strokeWidth={2} />}
          </button>
        ) : null}
        <button type="button" className="snd-change" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{open ? "Done" : "Change"}</button>
      </div>
      {open ? (
        <ul className="snd-list">
          {all.map((s) => (
            <li key={s.id}>
              <button type="button" className={`snd-opt${!value.off && value.id === s.id ? " on" : ""}`} onClick={() => choose({ id: s.id, off: false, auto: false })}>
                {!value.off && value.id === s.id ? <Check size={15} strokeWidth={2} aria-hidden /> : <Music size={15} strokeWidth={2} aria-hidden />}
                <span>{s.title}</span>
              </button>
              <button type="button" className="snd-play" onClick={() => listen(s)} aria-label={playing === s.id ? `Stop ${s.title}` : `Listen to ${s.title}`}>
                {playing === s.id ? <Pause size={15} strokeWidth={2} /> : <Play size={15} strokeWidth={2} />}
              </button>
            </li>
          ))}
          {library === null ? <li className="snd-more">Loading more sounds…</li> : null}
          <li>
            <button type="button" className={`snd-opt${value.off ? " on" : ""}`} onClick={() => choose({ id: "", off: true, auto: false })}>
              <VolumeX size={15} strokeWidth={2} aria-hidden /><span>No sound</span>
            </button>
          </li>
        </ul>
      ) : null}
    </div>
  );
}
