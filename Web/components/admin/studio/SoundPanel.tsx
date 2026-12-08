"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Music, Pause, Play, VolumeX } from "lucide-react";
import { api, type Sound } from "@/lib/api";
import type { SoundPick } from "./model";

// The track over the drop: the best fits for the words first, then the library. Start point and
// level are set here; `audition` is off when the editor's own preview already plays it.
export default function SoundPanel({ text, value, onChange, audition = true }: {
  text: string; value: SoundPick | null; onChange: (s: SoundPick | null) => void; audition?: boolean;
}) {
  const [library, setLibrary] = useState<Sound[]>([]);
  const [fits, setFits] = useState<Sound[]>([]);
  const [hearing, setHearing] = useState("");
  const [length, setLength] = useState(0);
  const audio = useRef<HTMLAudioElement | null>(null);
  const latest = useRef(value);
  latest.current = value;

  useEffect(() => {
    api<{ sounds?: Sound[] }>("/sounds").then((r) => setLibrary(r.sounds || [])).catch(() => {});
    return () => audio.current?.pause();
  }, []);

  const body = text.trim();
  useEffect(() => {
    if (body.length < 12) return;
    const t = window.setTimeout(() => {
      api<{ sounds: Sound[] }>("/sounds/match", { body: { text: body, kind: "confession" } })
        .then((r) => {
          setFits(r.sounds);
          const v = latest.current;
          if ((!v || v.auto) && r.sounds[0]) onChange({ id: r.sounds[0].id, auto: true, start: v?.start ?? 0, volume: v?.volume ?? 1 });
        })
        .catch(() => {});
    }, 900);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [body]);

  const current = [...fits, ...library].find((s) => s.id === value?.id) || null;
  useEffect(() => {
    setLength(0);
    if (!current) return;
    const a = new Audio();
    a.preload = "metadata";
    a.onloadedmetadata = () => setLength(Number.isFinite(a.duration) ? a.duration : 0);
    a.src = current.url;
  }, [current?.url]); // eslint-disable-line react-hooks/exhaustive-deps

  function listen(s: Sound) {
    audio.current?.pause();
    if (hearing === s.id) { setHearing(""); return; }
    const a = new Audio(s.url);
    a.currentTime = value?.id === s.id ? value.start : 0;
    a.volume = Math.min(1, (value?.id === s.id ? value.volume : 1) * 0.6);
    a.onended = () => setHearing("");
    audio.current = a;
    a.play().then(() => setHearing(s.id)).catch(() => setHearing(""));
  }

  const rest = library.filter((s) => !fits.some((f) => f.id === s.id));
  const row = (s: Sound) => (
    <li key={s.id}>
      <button type="button" className={`st-opt${value?.id === s.id ? " on" : ""}`} onClick={() => onChange({ id: s.id, auto: false, start: 0, volume: value?.volume ?? 1 })}>
        {value?.id === s.id ? <Check size={16} strokeWidth={2} aria-hidden /> : <Music size={16} strokeWidth={2} aria-hidden />}
        <span>{s.title}</span>
      </button>
      {audition ? (
        <button type="button" className="st-mini" onClick={() => listen(s)} aria-label={hearing === s.id ? `Stop ${s.title}` : `Listen to ${s.title}`}>
          {hearing === s.id ? <Pause size={15} strokeWidth={2} /> : <Play size={15} strokeWidth={2} />}
        </button>
      ) : null}
    </li>
  );

  if (!library.length && !fits.length) {
    return <p className="st-hint">No sounds yet. Add some on the <Link href="/admin/sounds">Sounds</Link> page.</p>;
  }

  return (
    <div className="st-sound">
      {value && current ? (
        <div className="st-sound-now">
          <label className="st-range">
            <span>Start at {Math.floor(value.start / 60)}:{String(Math.round(value.start % 60)).padStart(2, "0")}</span>
            <input type="range" min={0} max={Math.max(0, Math.floor(length - 5))} step={0.5} value={value.start} disabled={length < 6}
              onChange={(e) => onChange({ ...value, auto: false, start: Number(e.target.value) })} />
          </label>
          <label className="st-range">
            <span>Sound level {Math.round(value.volume * 100)}%</span>
            <input type="range" min={0.1} max={1} step={0.05} value={value.volume} onChange={(e) => onChange({ ...value, volume: Number(e.target.value) })} />
          </label>
        </div>
      ) : null}
      <ul className="st-list">
        {fits.length ? <li className="st-list-head">Fits these words</li> : null}
        {fits.map(row)}
        {rest.length ? <li className="st-list-head">All sounds</li> : null}
        {rest.map(row)}
        <li>
          <button type="button" className={`st-opt${!value ? " on" : ""}`} onClick={() => onChange(null)}>
            <VolumeX size={16} strokeWidth={2} aria-hidden /><span>No sound</span>
          </button>
        </li>
      </ul>
    </div>
  );
}
