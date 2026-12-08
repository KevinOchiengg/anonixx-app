import type { FilterId, VideoOverlay } from "@/lib/videoEdit";

export type Format = "video" | "photo" | "text" | "voice" | "poll";
export type Step = "pick" | "edit" | "post";

// A picked or recorded file. `url` plays it here (object URL, or the uploaded copy for a draft);
// `remote` is the uploaded copy once there is one.
export type Media = {
  id: string;
  kind: "video" | "image";
  url: string;
  file?: File;
  remote?: string;
  duration: number;
  w: number;
  h: number;
};

export type Clip = { id: string; media: string; start: number; end: number; speed: number };
export type Layer = VideoOverlay & { id: string };

export type SoundPick = { id: string; auto: boolean; start: number; volume: number };

export type Studio = {
  format: Format;
  media: Media[];
  clips: Clip[];
  photos: string[];          // media ids, in order; the first is the cover
  photoSeconds: number;      // 0: the viewer swipes; otherwise each photo turns on its own
  layers: Layer[];
  filter: FilterId;
  volume: number;            // the clips' own sound
  voice: { url: string; file?: Blob; remote?: string; volume: number; seconds: number } | null;
  sound: SoundPick | null;
  coverAt: number;
  text: string;
  question: string;
  options: string[];
  mature: boolean;
  share: boolean;
  guestPreview: boolean;
  promo: "" | "pin" | "boost";
  promoHours: number;
  laterAt: string;           // local datetime input value; "" posts now
};

export const blank = (format: Format = "video"): Studio => ({
  format, media: [], clips: [], photos: [], photoSeconds: 0, layers: [], filter: "none", volume: 1,
  voice: null, sound: null, coverAt: 0, text: "", question: "", options: ["", ""],
  mature: false, share: false, guestPreview: false, promo: "", promoHours: 24, laterAt: "",
});

export const uid = () => Math.random().toString(36).slice(2, 10);

export const clipLength = (c: Clip) => (c.end - c.start) / (c.speed || 1);
export const totalLength = (clips: Clip[]) => clips.reduce((n, c) => n + clipLength(c), 0);

// Where a moment of the edited video falls: which clip, and the time in its file.
export function locate(clips: Clip[], t: number): { i: number; fileT: number; before: number } {
  let before = 0;
  for (let i = 0; i < clips.length; i++) {
    const len = clipLength(clips[i]);
    if (t < before + len || i === clips.length - 1) {
      return { i, fileT: Math.min(clips[i].start + Math.max(0, t - before) * clips[i].speed, clips[i].end), before };
    }
    before += len;
  }
  return { i: 0, fileT: 0, before: 0 };
}

export const STICKERS = ["🔥", "💋", "😈", "🤫", "👀", "💦", "🍑", "🥀", "❤️‍🔥", "😮‍💨", "🫦", "🌙", "🖤", "🙈", "💔", "✨"];
export const WORD_STICKERS = ["No names", "Tonight", "Confession", "Plot twist", "Don't judge", "18+", "Real story", "Part 2?"];

export const PROMO_HOURS: [number, string][] = [[6, "6 hours"], [24, "1 day"], [72, "3 days"], [168, "7 days"]];
export const MAX_TEXT = 900;
export const MAX_PHOTOS = 9;
export const MAX_VIDEO_MB = 500;
export const MAX_PHOTO_MB = 5;
