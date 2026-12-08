// Video edits. The studio renders them into the file on the web; anything still in the edit
// (trim, timed text, speed, filter, sound levels, clips from the app) is applied by every player.
// Same rules as Frontend/src/utils/videoEdit.js and the backend's clean_video_edit.

export const MAX_CLIP_SECONDS = 180;
export const MIN_CLIP_SECONDS = 1;
export const MAX_OVERLAYS = 10;
export const MAX_OVERLAY_CHARS = 80;
export const MAX_CLIPS = 10;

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
  rot?: number;   // degrees
  scale?: number;
};

export type VideoClip = { url: string; start: number; end: number; speed?: number };

export type FilterId = "none" | "warm" | "cool" | "noir" | "fade" | "vivid" | "dusk" | "glow";

export type VideoEdit = {
  start: number;
  end: number;
  overlays: VideoOverlay[];
  speed?: number;
  filter?: FilterId;
  volume?: number;                          // the clip's own sound, 0–1
  voice?: { url: string; volume: number } | null;
  clips?: VideoClip[];
};

// Each look as a CSS filter (players, previews) and an ffmpeg chain (the web render).
export const FILTERS: { id: FilterId; label: string; css: string; ff: string; tint: [string, number] | null }[] = [
  { id: "none", label: "Normal", css: "none", ff: "", tint: null },
  { id: "warm", label: "Warm", css: "sepia(0.18) saturate(1.15) brightness(1.03)", ff: "colorbalance=rs=0.08:gs=0.02:bs=-0.08,eq=saturation=1.15:brightness=0.02", tint: ["#ff8a3d", 0.12] },
  { id: "cool", label: "Cool", css: "saturate(0.95) hue-rotate(12deg) brightness(1.02)", ff: "colorbalance=rs=-0.08:bs=0.1,eq=saturation=0.95", tint: ["#3d8bff", 0.12] },
  { id: "noir", label: "Noir", css: "grayscale(1) contrast(1.2)", ff: "hue=s=0,eq=contrast=1.2", tint: ["#000000", 0.3] },
  { id: "fade", label: "Faded", css: "contrast(0.85) brightness(1.08) saturate(0.8)", ff: "eq=contrast=0.85:brightness=0.05:saturation=0.8", tint: ["#ffffff", 0.1] },
  { id: "vivid", label: "Vivid", css: "saturate(1.45) contrast(1.08)", ff: "eq=saturation=1.45:contrast=1.08", tint: ["#ff3b7a", 0.05] },
  { id: "dusk", label: "Dusk", css: "sepia(0.25) hue-rotate(-20deg) saturate(1.2) brightness(0.92)", ff: "colorbalance=rs=0.1:gs=-0.05:bs=0.06,eq=brightness=-0.04:saturation=1.2", tint: ["#8a3dff", 0.14] },
  { id: "glow", label: "Glow", css: "brightness(1.12) saturate(1.1) contrast(0.95)", ff: "eq=brightness=0.06:saturation=1.1:contrast=0.95", tint: ["#ffd6a0", 0.1] },
];
export const filterCss = (id?: FilterId) => FILTERS.find((f) => f.id === id)?.css || "none";

export const SPEEDS = [0.5, 0.75, 1, 1.5, 2] as const;

// A fresh edit for a clip of `duration` seconds: anything longer than the cap is cut to
// its first three minutes.
export function defaultEdit(duration: number): VideoEdit {
  return { start: 0, end: Math.min(duration || MAX_CLIP_SECONDS, MAX_CLIP_SECONDS), overlays: [] };
}

// How long the edited video plays for.
export function editLength(edit: VideoEdit | null | undefined, duration = 0): number {
  if (!edit) return duration;
  if (edit.clips?.length) return edit.clips.reduce((n, c) => n + (c.end - c.start) / (c.speed || 1), 0);
  return ((edit.end || duration) - edit.start) / (edit.speed || 1);
}

export const isTimed = (o: VideoOverlay) => o.at != null || o.until != null;
export const showsAt = (o: VideoOverlay, t: number | undefined) =>
  t == null ? !isTimed(o) : (o.at ?? 0) <= t && t < (o.until ?? Infinity);

// Whether the edit changes anything worth sending — an untouched full-length clip needs no edit.
export function isMeaningful(edit: VideoEdit | null | undefined, duration: number): edit is VideoEdit {
  if (!edit) return false;
  return edit.overlays.length > 0 || edit.start > 0.05 || edit.end < duration - 0.05
    || (edit.speed ?? 1) !== 1 || (edit.filter ?? "none") !== "none" || (edit.volume ?? 1) < 1
    || !!edit.voice || !!edit.clips?.length;
}

export function fmtTime(s: number) {
  const t = Math.max(0, Math.round(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}
