import type { VideoEdit } from "./videoEdit";
import { stripMarks } from "./captionMarks";
import { cachedGet, forgetGets, rememberGet } from "./backNav";

export const API_URL =(process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1").replace(/\/$/, "");
// Canonicals, the sitemap and robots are built from this, so a missing env var must never
// tell Google the site lives on localhost.
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://anonixx.com").replace(/\/$/, "");

// Short text drops with no likes or replies stay out of search. Same as THIN_DROP_CHARS in public.py.
export const THIN_DROP_CHARS = 80;
export const isThinDrop = (p: Pick<Post, "content" | "likes_count" | "thread_count" | "media_type" | "images">) =>
  p.media_type !== "image" && p.media_type !== "video" && !p.images?.length &&
  (p.content || "").trim().length < THIN_DROP_CHARS && (p.likes_count || 0) + (p.thread_count || 0) === 0;

export type Poll = {
  question: string;
  options: { text: string; votes: number | null; percent: number | null }[];
  total_votes: number;
  voted_option: number | null;
  images?: string[] | null;
  by_gender?: { gender: "female" | "male"; option: number; percent: number }[];
};

export type Post = {
  id: string;
  content: string;
  anonymous_name: string | null;
  avatar_url: string | null;
  author_gender?: string | null;
  is_admin_drop: boolean;
  mood_tag: string | null;
  font_style?: string | null;
  // Paid drop: video_url is a short clear preview; POST /drops/{id}/unlock returns the full video.
  paywall?: { price: number; preview_seconds: number; unlocked: boolean } | null;
  guest_preview?: boolean;   // admin video drops: guests watch 9 seconds, then sign up
  // text drops: the poster's font (lib/dropFonts.ts)
  kind?: "hookup" | "confession" | null;
  // Feed card category (Backend drop_category): hookups are "linkup".
  category?: "curiosity" | "vulnerable" | "linkup" | null;
  topics?: string[] | null;
  ad_context?: string[] | null;
  hookup?: {
    age: number; gender: string | null; area: string; looking_for: string | null; age_min: number | null; age_max: number | null; vibes: string[]; fresh_window?: string | null;
    guided?: { craving: string | null; traits: string[]; hosting: string | null; public_first?: boolean; tone: string | null; ai_generated: boolean; meet_when?: string | null } | null;
  } | null;
  sensitivity: "general" | "mature";
  blur?: boolean;
  media_url: string | null;
  media_type: "image" | "video" | "voice" | null;
  video_url: string | null;
  // The same video cut into HLS pieces on R2, once the server has prepared it.
  hls_url?: string | null;
  // Official drop carrying an affiliate offer: a labelled link with its disclosure.
  offer?: { id: string; cta: string; name: string; disclosure: string } | null;
  video_edit?: VideoEdit | null;
  cover_url?: string | null;
  sound?: { id: string; title: string; url: string; mute_original: boolean; start?: number; volume?: number } | null;
  promo_kind?: "pin" | "boost" | null;
  audio_url: string | null;
  audio_envelope?: string | null;
  audio_captions?: { s: number; e: number; t: string }[] | null;
  audiogram_url?: string | null;
  social_share?: boolean;
  image_url: string | null;
  images: string[] | null;
  images_auto?: number | null;
  card_image_url: string | null;
  poll: Poll | null;
  thread_count: number;
  views_count: number;
  likes_count: number;
  saves_count?: number;
  created_at: string;
  time_ago: string;
  is_liked?: boolean;
  is_saved?: boolean;
  is_own_post?: boolean;
  user_id?: string;
  type?: string;
  live_until?: string | null;
  linkup_count?: number;
};

export type Sound = { id: string; title: string; mood: string; url: string };

export type FeedPage = { posts: Post[]; next_cursor: string | null; has_more: boolean };

// Server-side fetches revalidate so crawlers get fast cached HTML but fresh posts still appear.
async function get<T>(path: string, revalidate = 60): Promise<T | null> {
  try {
    const res = await fetch(`${API_URL}${path}`, { next: { revalidate } });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export const fetchPublicFeed = (cursor?: string | null) =>
  get<FeedPage>(`/public/feed${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);

export type PublicDrop = { restricted: true; id: string } | { restricted: false; post: Post };
export const fetchPublicDrop = (id: string) => get<PublicDrop>(`/public/drops/${encodeURIComponent(id)}`, 3600);

export type Sitemap = { total: number; pages: number; items: { id: string; lastmod: string }[] };
export const fetchSitemap = (page = 0) => get<Sitemap>(`/public/sitemap?page=${page}`, 3600);
export type PublicTopic = { id: string; label: string };
export const fetchPublicTopics = () => get<{ topics: PublicTopic[] }>("/public/topics", 3600);
export const fetchPublicTopic = (id: string) =>
  get<{ topic: string; label: string; posts: Post[] }>(`/public/topics/${encodeURIComponent(id)}`, 3600);

export type PublicPlace = { id: string; label: string };
export const fetchPublicConfessions = () =>
  get<{ posts: Post[]; topics: PublicTopic[]; places: PublicPlace[] }>("/public/confessions", 3600);
export const fetchLiveNow = () =>
  get<{ lives: import("@/lib/lives").LiveCard[] }>("/lives?tab=live&platform=web", 60);
export const fetchPublicPlaces = () => get<{ places: PublicPlace[] }>("/public/places", 3600);
export const fetchPublicPlace = (id: string) =>
  get<{ place: string; label: string; posts: Post[] }>(`/public/places/${encodeURIComponent(id)}`, 3600);

// The visitor's country, as set by middleware.ts from the host's geolocation. Sent to the
// API as X-Country so the feed can put local confessions first.
export function viewerCountry(): string | null {
  if (typeof document === "undefined") return null;
  const m = document.cookie.match(/(?:^|;\s*)anx_cc=([A-Z]{2})/);
  return m ? m[1] : null;
}
/** The visitor's region code and city, as set by middleware.ts. Analytics only. */
export function viewerPlace(): { region: string | null; city: string | null } {
  if (typeof document === "undefined") return { region: null, city: null };
  const m = document.cookie.match(/(?:^|;\s*)anx_geo=([^;]*)/);
  if (!m) return { region: null, city: null };
  let raw = "";
  try { raw = decodeURIComponent(m[1]); } catch { return { region: null, city: null }; }
  const [region, city] = raw.split("|");
  return { region: region || null, city: city || null };
}

/** Where and when the viewer is: country for the local-first feed, time zone for the hour (feed and ads). */
export const placeHeaders = (): Record<string, string> => {
  const h: Record<string, string> = {};
  const c = viewerCountry();
  if (c) h["X-Country"] = c;
  const tz = deviceTz();
  if (tz) h["X-Tz"] = tz;
  return h;
};

// Browser-side page loader for infinite scroll.
export async function loadMoreClient(cursor?: string | null, like?: string): Promise<FeedPage | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  try {
    // The device id lets the feed skip what this browser has seen and learn what it likes.
    // `like`: the shared drop the visit started on, so what follows is more like it.
    const q = cursor ? `?cursor=${encodeURIComponent(cursor)}` : like ? `?like=${encodeURIComponent(like)}` : "";
    const res = await fetch(`${API_URL}/public/feed${q}`, {
      signal: ctl.signal, headers: { ...placeHeaders(), "X-Device-Id": getDeviceId() },
    });
    return res.ok ? ((await res.json()) as FeedPage) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function teaser(text: string, max = 155): string {
  const t = stripMarks(text || "").replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

// ── Authenticated client ─────────────────────────────────────────────────────

const TOKEN_KEY = "anonixx_token";
const MODE_KEY = "anonixx_adult";

export const getToken = (): string | null => {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
};
export const setToken = (t: string | null) => {
  try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch { /* storage blocked */ }
};
export const setAdultMode = (on: boolean) => {
  try { on ? localStorage.setItem(MODE_KEY, "1") : localStorage.removeItem(MODE_KEY); } catch { /* storage blocked */ }
};
const adultMode = () => {
  try { return localStorage.getItem(MODE_KEY) === "1"; } catch { return false; }
};

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function errorText(body: unknown, fallback: string): string {
  const d = (body as { detail?: unknown } | null)?.detail;
  if (typeof d === "string") return d;
  if (d && typeof d === "object" && "message" in d) return String((d as { message: unknown }).message);
  if (Array.isArray(d) && d[0] && typeof d[0] === "object") return String((d[0] as { msg?: string }).msg || fallback);
  return fallback;
}

export async function api<T = unknown>(
  path: string,
  opts: { method?: string; body?: unknown; adult?: boolean; timeout?: number } = {},
): Promise<T> {
  const headers: Record<string, string> = placeHeaders();
  if (path.startsWith("/auth/") || path.startsWith("/search") || path.startsWith("/ads") || path.startsWith("/referrals")) headers["X-Device-Id"] = getDeviceId();
  const token = getToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
    if (opts.adult || adultMode()) headers["X-Content-Mode"] = "full";
  } else if (typeof window !== "undefined") {
    // Guests in a browser get 18+ posts, veiled until they tap "I'm 18+". Server renders (what Google reads) never ask.
    headers["X-Content-Mode"] = "full";
  }
  const isForm = typeof FormData !== "undefined" && opts.body instanceof FormData;
  const method = opts.method || (opts.body !== undefined ? "POST" : "GET");
  if (method === "GET") {
    const kept = cachedGet(path);
    if (kept !== undefined) return kept as T;
  }
  if (opts.body !== undefined && !isForm) headers["Content-Type"] = "application/json";

  // Uploads can legitimately take a while; everything else gives up on a stalled connection.
  const ctl = isForm ? null : new AbortController();
  const timer = ctl ? setTimeout(() => ctl.abort(), opts.timeout ?? 25000) : null;
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: opts.body === undefined ? undefined : isForm ? (opts.body as FormData) : JSON.stringify(opts.body),
      signal: ctl?.signal,
    });
    text = await res.text();
  } catch {
    if (ctl?.signal.aborted) throw new ApiError(0, "Slow connection. Try again in a moment.");
    throw new ApiError(0, "Can't reach Anonixx right now. Check your connection.");
  } finally {
    if (timer) clearTimeout(timer);
  }
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* non-JSON body */ }
  if (!res.ok) {
    const d = (data as { detail?: { code?: string } } | null)?.detail;
    throw new ApiError(res.status, errorText(data, `Something went wrong (${res.status}).`), typeof d === "object" && d ? d.code : undefined);
  }
  if (method === "GET") rememberGet(path, data);
  else forgetGets();
  return data as T;
}

export type AuthUser = {
  id: string;
  email: string;
  username: string | null;
  anonymous_name: string | null;
  avatar_url: string | null;
  bio?: string | null;
  is_admin: boolean;
  is_super_admin?: boolean;
  gender?: string | null;
  coin_balance: number;
  age_verified: boolean;
  is_premium?: boolean;
  premium_until?: string | null;
  feed_location_scope?: string | null;
  has_password?: boolean;
};

export const COST = { post: 3, linkUp: 6 };

export function compact(n: number) {
  return n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n);
}

export type FeedAd = {
  id: string;
  title: string;
  link_url: string;
  media_url?: string | null;
  media_type?: "image" | "gif" | "video" | "audio" | null;
  cover_url?: string | null;
  video_edit?: VideoEdit | null;
  sound?: { id: string; title: string; url: string; mute_original: boolean; start?: number; volume?: number } | null;
  cta?: string | null;
  shop?: string | null;
  price?: number | null;
  currency?: string | null;
  adult?: boolean;
  ad_type?: string;
  advertiser_name?: string | null;
  advertiser_avatar?: string | null;
  interests?: string[];
  context_only?: boolean;
  thread_id?: string;
  likes_count?: number;
  comments_count?: number;
  shares_count?: number;
  liked?: boolean;
  variant?: number;
};

export function getDeviceId(): string {
  try {
    let id = localStorage.getItem("anonixx_device_id");
    if (!id) {
      id = (crypto.randomUUID?.() || String(Date.now()) + Math.random().toString(36).slice(2));
      localStorage.setItem("anonixx_device_id", id);
    }
    return id;
  } catch {
    return "";
  }
}

/** This device's time zone (e.g. "Europe/Paris"), so admins can see the user's local time. */
export function deviceTz(): string | null {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch { return null; }
}
