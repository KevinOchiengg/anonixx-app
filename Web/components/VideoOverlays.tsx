import { showsAt, type VideoOverlay } from "@/lib/videoEdit";
import "../app/videooverlay.css";

// Text, stickers and captions over a video. Sized in container units so the studio preview and
// the full-screen feed match. `time` is seconds into the edited video; without it only untimed
// layers show.
export default function VideoOverlays({ overlays, time }: { overlays: VideoOverlay[] | null | undefined; time?: number }) {
  if (!overlays?.length) return null;
  const shown = overlays.filter((o) => showsAt(o, time));
  if (!shown.length) return null;
  return (
    <div className="vo-layer" aria-hidden>
      {shown.map((o, i) => (
        <span
          key={i}
          className={`vo vo-${o.size} vo-${o.style}${o.kind ? ` vo-k-${o.kind}` : ""}`}
          style={{
            left: `${o.x * 100}%`,
            top: `${o.y * 100}%`,
            transform: `translate(-50%, -50%) rotate(${o.rot || 0}deg) scale(${o.scale || 1})`,
          }}
        >
          {o.text}
        </span>
      ))}
    </div>
  );
}
