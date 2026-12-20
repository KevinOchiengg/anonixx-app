import type { VideoOverlay } from "@/lib/videoEdit";

export type Format = "video" | "photo" | "text" | "voice" | "poll";
export type PollMode = "none" | "two" | "one";
export type Step = "pick" | "edit" | "post";

// A picked file. `url` plays it here (object URL, or the uploaded copy for a draft);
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

// The part of the video that plays.
export type Clip = { media: string; start: number; end: number };
export type Layer = VideoOverlay & { id: string };

export type SoundPick = { id: string; auto: boolean; start: number; volume: number };

// An affiliate offer: the post runs as a "Sponsored" ad whose button opens the shop.
export type Offer = {
  on: boolean;
  shop: string;
  link: string;
  price: string;
  cta: string;               // "" uses "See it on <shop>"
  interests: string[];
  adult: boolean;
  commission: string;
  currency: string;
  until: string;             // local datetime input value; "" runs until paused
};

export type Studio = {
  format: Format;
  media: Media[];
  clip: Clip | null;
  photos: string[];          // media ids, in order; the first is the cover
  photoSeconds: number;      // 0: the viewer swipes; otherwise each photo turns on its own
  layers: Layer[];
  volume: number;            // the video's own sound
  sound: SoundPick | null;
  coverAt: number;           // seconds into the clip
  text: string;
  question: string;
  options: string[];
  pollMode?: PollMode;
  pollPics?: string[];
  audience?: "" | "all" | "adult"; // photos and videos: 18+ until switched to everyone       // uploaded photo urls: left, right (or one split photo)
  mature: boolean;
  sensitive?: boolean;       // blurred for everyone until tapped
  share: boolean;
  guestPreview: boolean;
  promo: "" | "pin" | "boost";
  promoHours: number;
  laterAt: string;           // local datetime input value; "" posts now
  offer: Offer;
};

export const blankOffer = (): Offer => ({
  on: false, shop: "", link: "", price: "", cta: "", interests: [], adult: false, commission: "", currency: "USD", until: "",
});

export const blank = (format: Format = "video"): Studio => ({
  format, media: [], clip: null, photos: [], photoSeconds: 0, layers: [], volume: 1, sound: null, coverAt: 0,
  text: "", question: "", options: ["", ""], mature: false, audience: "", share: true, guestPreview: false,
  promo: "", promoHours: 24, laterAt: "", offer: blankOffer(),
});

export const OFFER_CTAS = ["Shop now", "Order now", "Get the deal", "Learn more"];
export const offerCta = (o: Offer) => o.cta || (o.shop.trim() ? `See it on ${o.shop.trim()}`.slice(0, 40) : "Shop now");

export const uid = () => Math.random().toString(36).slice(2, 10);
export const clipLength = (c: Clip | null) => (c ? c.end - c.start : 0);
export const mediaOf = (s: Studio, id: string | undefined) => s.media.find((m) => m.id === id);

export const WORD_STICKERS = ["No names", "Tonight", "Confession", "Plot twist", "Don't judge", "18+", "Real story", "Part 2?"];

export const PROMO_HOURS: [number, string][] = [[6, "6 hours"], [24, "1 day"], [72, "3 days"], [168, "7 days"]];
export const MAX_TEXT = 900;
export const MAX_PHOTOS = 9;
export const MAX_VIDEO_MB = 500;
export const MAX_PHOTO_MB = 5;
