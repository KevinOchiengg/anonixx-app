"use client";
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Plus, X } from "lucide-react";
import SoundPanel from "./SoundPanel";
import { MAX_PHOTOS, type Studio } from "./model";

const PACES: [number, string][] = [[0, "Swipe"], [2, "2s"], [3, "3s"], [5, "5s"]];

// Photo mode: order (the first is the cover), whether they turn on their own, and the sound.
export default function PhotoEdit({ s, set, onAdd }: { s: Studio; set: (fn: (s: Studio) => Studio) => void; onAdd: () => void }) {
  const photos = s.photos.map((id) => s.media.find((m) => m.id === id)).filter(Boolean) as Studio["media"];
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (!s.photoSeconds || photos.length < 2) return;
    const t = window.setInterval(() => setAt((i) => (i + 1) % photos.length), s.photoSeconds * 1000);
    return () => window.clearInterval(t);
  }, [s.photoSeconds, photos.length]);
  const shown = photos[Math.min(at, photos.length - 1)];

  function move(i: number, dir: -1 | 1) {
    set((x) => {
      const j = i + dir;
      if (j < 0 || j >= x.photos.length) return x;
      const p = [...x.photos];
      [p[i], p[j]] = [p[j], p[i]];
      return { ...x, photos: p };
    });
  }

  return (
    <div className="st-edit">
      <div className="st-stage-wrap">
        <div className="st-stage photo">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {shown ? <img src={shown.url} alt="" /> : null}
          {photos.length > 1 ? <div className="st-dots">{photos.map((p, i) => <i key={p.id} className={i === at ? "on" : ""} />)}</div> : null}
        </div>
      </div>
      <div className="st-panel">
        <div className="st-photos">
          {photos.map((p, i) => (
            <div key={p.id} className={`st-photo${i === at ? " on" : ""}`} onClick={() => setAt(i)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt={`Photo ${i + 1}`} />
              {i === 0 ? <em>Cover</em> : null}
              <div>
                <button type="button" aria-label="Move left" disabled={i === 0} onClick={(e) => { e.stopPropagation(); move(i, -1); }}><ChevronLeft size={14} strokeWidth={2} /></button>
                <button type="button" aria-label="Remove" onClick={(e) => { e.stopPropagation(); set((x) => ({ ...x, photos: x.photos.filter((id) => id !== p.id) })); }}><X size={14} strokeWidth={2} /></button>
                <button type="button" aria-label="Move right" disabled={i === photos.length - 1} onClick={(e) => { e.stopPropagation(); move(i, 1); }}><ChevronRight size={14} strokeWidth={2} /></button>
              </div>
            </div>
          ))}
          {photos.length < MAX_PHOTOS ? <button type="button" className="st-photo add" onClick={onAdd} aria-label="Add photos"><Plus size={22} strokeWidth={2} /></button> : null}
        </div>
        {photos.length > 1 ? (
          <div className="st-seg-row">
            <span className="st-time">Turns</span>
            <div className="st-seg" role="group" aria-label="How photos turn">
              {PACES.map(([v, l]) => <button key={v} type="button" className={s.photoSeconds === v ? "on" : ""} onClick={() => set((x) => ({ ...x, photoSeconds: v }))}>{l}</button>)}
            </div>
          </div>
        ) : null}
        <SoundPanel text={s.text} value={s.sound} onChange={(v) => set((x) => ({ ...x, sound: v }))} />
      </div>
    </div>
  );
}
