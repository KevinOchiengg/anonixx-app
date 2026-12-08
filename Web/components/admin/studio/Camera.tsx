"use client";
import { useEffect, useRef, useState } from "react";
import { RefreshCw, Timer, X, Check, Undo2 } from "lucide-react";

const LIMITS = [15, 60, 180] as const;
const COUNTDOWNS = [0, 3, 10] as const;

function mime() {
  for (const t of ["video/mp4;codecs=avc1,mp4a", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"]) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(t)) return t;
  }
  return "";
}

// Records in segments like TikTok: tap to record, tap to pause, each piece becomes a clip.
export default function Camera({ onDone, onClose }: { onDone: (files: File[]) => void; onClose: () => void }) {
  const view = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef(0);
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [limit, setLimit] = useState<number>(60);
  const [countdown, setCountdown] = useState<number>(0);
  const [count, setCount] = useState(0);
  const [segments, setSegments] = useState<{ file: File; seconds: number }[]>([]);
  const [live, setLive] = useState(0);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState("");
  const used = segments.reduce((n, s) => n + s.seconds, 0);

  useEffect(() => {
    let dead = false;
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: facing, width: { ideal: 1080 }, height: { ideal: 1920 } }, audio: true })
      .then((s) => {
        if (dead) { s.getTracks().forEach((t) => t.stop()); return; }
        stream.current = s;
        if (view.current) view.current.srcObject = s;
      })
      .catch(() => setError("Allow the camera and microphone to record here."));
    return () => { dead = true; stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
  }, [facing]);

  useEffect(() => {
    if (!recording) return;
    const t = window.setInterval(() => {
      const s = (performance.now() - startedAt.current) / 1000;
      setLive(s);
      if (used + s >= limit) stop();
    }, 100);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recording, used, limit]);

  function begin() {
    const s = stream.current;
    if (!s) return;
    const type = mime();
    const r = new MediaRecorder(s, type ? { mimeType: type } : undefined);
    chunks.current = [];
    r.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
    r.onstop = () => {
      const seconds = (performance.now() - startedAt.current) / 1000;
      const kind = (r.mimeType || "video/webm").split(";")[0];
      const file = new File(chunks.current, `take-${Date.now()}.${kind.includes("mp4") ? "mp4" : "webm"}`, { type: kind });
      if (seconds > 0.4) setSegments((l) => [...l, { file, seconds }]);
      setLive(0);
    };
    rec.current = r;
    startedAt.current = performance.now();
    r.start(250);
    setRecording(true);
  }

  function stop() {
    if (rec.current?.state === "recording") rec.current.stop();
    setRecording(false);
  }

  function press() {
    if (recording) return stop();
    if (used >= limit) return;
    if (!countdown) return begin();
    setCount(countdown);
    let n = countdown;
    const t = window.setInterval(() => {
      n -= 1;
      setCount(n);
      if (n <= 0) { window.clearInterval(t); begin(); }
    }, 1000);
  }

  const pct = Math.min(100, ((used + live) / limit) * 100);

  return (
    <div className="st-cam" role="dialog" aria-label="Camera">
      <video ref={view} className={facing === "user" ? "mirror" : ""} autoPlay muted playsInline />
      <div className="st-cam-bar" aria-hidden>
        {segments.map((s, i) => <i key={i} style={{ width: `${(s.seconds / limit) * 100}%` }} />)}
        <b style={{ width: `${pct}%` }} />
      </div>
      <div className="st-cam-top">
        <button type="button" className="st-round" onClick={onClose} aria-label="Close camera"><X size={22} strokeWidth={2} /></button>
        <div className="st-chips">
          {LIMITS.map((l) => (
            <button key={l} type="button" className={limit === l ? "on" : ""} disabled={segments.length > 0} onClick={() => setLimit(l)}>{l < 60 ? `${l}s` : `${l / 60}m`}</button>
          ))}
        </div>
        <div className="st-cam-side">
          <button type="button" className="st-round" onClick={() => setFacing((f) => (f === "user" ? "environment" : "user"))} aria-label="Flip camera" disabled={recording}><RefreshCw size={20} strokeWidth={2} /></button>
          <button type="button" className={`st-round${countdown ? " on" : ""}`} onClick={() => setCountdown((c) => COUNTDOWNS[(COUNTDOWNS.indexOf(c as 0) + 1) % COUNTDOWNS.length])} aria-label={`Timer ${countdown ? `${countdown} seconds` : "off"}`}>
            <Timer size={20} strokeWidth={2} />{countdown ? <small>{countdown}s</small> : null}
          </button>
        </div>
      </div>
      {count > 0 ? <div className="st-count" aria-live="assertive">{count}</div> : null}
      {error ? <p className="st-cam-err">{error}</p> : null}
      <div className="st-cam-foot">
        <button type="button" className="st-round" disabled={!segments.length || recording} onClick={() => setSegments((l) => l.slice(0, -1))} aria-label="Delete last take"><Undo2 size={20} strokeWidth={2} /></button>
        <button type="button" className={`st-shutter${recording ? " rec" : ""}`} onClick={press} disabled={!!error || count > 0 || (!recording && used >= limit)} aria-label={recording ? "Pause recording" : "Record"}><span /></button>
        <button type="button" className="st-round primary" disabled={!segments.length || recording} onClick={() => onDone(segments.map((s) => s.file))} aria-label="Use these takes"><Check size={22} strokeWidth={2} /></button>
      </div>
    </div>
  );
}
