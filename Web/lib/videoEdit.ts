// Video edits: a trim window, text and captions (timed or whole-video) and the clip's sound level.
// The web studio also bakes them into the file; every player applies what the drop carries.
// Same rules as Frontend/src/utils/videoEdit.js and the backend's clean_video_edit.

export const MAX_CLIP_SECONDS = 180;
export const MIN_CLIP_SECONDS = 1;
export const MAX_OVERLAYS = 10;
export const MAX_OVERLAY_CHARS = 80;

export type OverlaySize = "s" | "m" | "l";
export type OverlayStyle = "shadow" | "dark" | "coral" | "light";
export type OverlayKind = "text" | "sticker" | "caption";

export type VideoOverlay = {
  text: string;
  x: number; // centre, 0–1 across the frame
  y: number; // centre, 0–1 down the frame
  size: OverlaySize;
  style: OverlayStyle;
  kind?: OverlayKind;
  at?: number;    // seconds into the edited video it appears
  until?: number; // seconds into the edited video it goes
};

export type VideoEdit = {
  start: number;
  end: number;
  overlays: VideoOverlay[];
  volume?: number;   // the clip's own sound, 0–1
};

// A fresh edit for a clip of `duration` seconds: anything longer than the cap is cut to
// its first three minutes.
export function defaultEdit(duration: number): VideoEdit {
  return { start: 0, end: Math.min(duration || MAX_CLIP_SECONDS, MAX_CLIP_SECONDS), overlays: [] };
}

export const isTimed = (o: VideoOverlay) => o.at != null || o.until != null;
export const showsAt = (o: VideoOverlay, t: number | undefined) =>
  t == null ? !isTimed(o) : (o.at ?? 0) <= t && t < (o.until ?? Infinity);

// Whether the edit changes anything worth sending — an untouched full-length clip needs no edit.
export function isMeaningful(edit: VideoEdit | null | undefined, duration: number): edit is VideoEdit {
  if (!edit) return false;
  return edit.overlays.length > 0 || edit.start > 0.05 || edit.end < duration - 0.05 || (edit.volume ?? 1) < 1;
}

export function fmtTime(s: number) {
  const t = Math.max(0, Math.round(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}
