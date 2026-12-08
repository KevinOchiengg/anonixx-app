/** Video edits (same rules as the website's lib/videoEdit.ts and the backend). The studio sends
 * them with the post and every player applies them: trim, speed, look, timed text and stickers,
 * the clip's own sound level, a voiceover, and several clips played in order. */
export const MAX_CLIP_SECONDS = 180;
export const MIN_CLIP_SECONDS = 1;
export const MAX_OVERLAYS = 10;
export const MAX_OVERLAY_CHARS = 80;
export const MAX_CLIPS = 10;

// Each look as a tint laid over the video (the app can't filter the picture itself).
export const FILTERS = [
  { id: 'none', label: 'Normal', tint: null },
  { id: 'warm', label: 'Warm', tint: ['#ff8a3d', 0.12] },
  { id: 'cool', label: 'Cool', tint: ['#3d8bff', 0.12] },
  { id: 'noir', label: 'Noir', tint: ['#000000', 0.3] },
  { id: 'fade', label: 'Faded', tint: ['#ffffff', 0.1] },
  { id: 'vivid', label: 'Vivid', tint: ['#ff3b7a', 0.05] },
  { id: 'dusk', label: 'Dusk', tint: ['#8a3dff', 0.14] },
  { id: 'glow', label: 'Glow', tint: ['#ffd6a0', 0.1] },
];
export const filterTint = (id) => FILTERS.find((f) => f.id === id)?.tint || null;
export const SPEEDS = [0.5, 0.75, 1, 1.5, 2];

// A fresh edit for a clip of `duration` seconds: anything longer than the cap
// opens cut to its first three minutes.
export const defaultEdit = (duration) => ({
  start: 0,
  end: Math.min(duration || MAX_CLIP_SECONDS, MAX_CLIP_SECONDS),
  overlays: [],
});

export const clipLength = (c) => (c.end - c.start) / (c.speed || 1);

// How long the edited video plays for.
export const editLength = (edit, duration = 0) => {
  if (!edit) return duration;
  if (edit.clips?.length) return edit.clips.reduce((n, c) => n + clipLength(c), 0);
  return ((edit.end || duration) - edit.start) / (edit.speed || 1);
};

export const isTimed = (o) => o.at != null || o.until != null;
export const showsAt = (o, t) => (t == null ? !isTimed(o) : (o.at ?? 0) <= t && t < (o.until ?? Infinity));

// Where a moment of the edited video falls: which clip, and the time in its file.
export const locate = (clips, t) => {
  let before = 0;
  for (let i = 0; i < clips.length; i++) {
    const len = clipLength(clips[i]);
    if (t < before + len || i === clips.length - 1) {
      return { i, fileT: Math.min(clips[i].start + Math.max(0, t - before) * (clips[i].speed || 1), clips[i].end), before };
    }
    before += len;
  }
  return { i: 0, fileT: 0, before: 0 };
};

// Whether the edit changes anything worth sending.
export const isMeaningful = (edit, duration) =>
  !!edit && (edit.overlays.some((o) => o.text.trim()) || edit.start > 0.05 || edit.end < duration - 0.05
    || (edit.speed ?? 1) !== 1 || (edit.filter ?? 'none') !== 'none' || (edit.volume ?? 1) < 1
    || !!edit.voice || !!edit.clips?.length);

export const withoutEmptyText = (edit) =>
  edit ? { ...edit, overlays: edit.overlays.filter((o) => o.text.trim()) } : null;

export const fmtTime = (s) => {
  const t = Math.max(0, Math.round(s || 0));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};
