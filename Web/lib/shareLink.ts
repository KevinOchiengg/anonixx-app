"use client";
// Drop share links: tagged so the Visitors page shows shares as a source, with the sharer's
// invite code (?r=) so a friend who joins later still credits them. App twin: Frontend/src/utils/shareLink.js.
import { api } from "./api";

/** Temporary WhatsApp button on the feed rail, while traffic grows. Set to false to remove it. */
export const QUICK_WHATSAPP = true;

export type ShareMedium = "whatsapp" | "telegram" | "x" | "copy" | "native";

const INVITE_KEY = "anx_invite";
const INVITE_DAYS = 30;

let mine: { uid: string; code: Promise<string | null> } | null = null;

/** The signed-in person's invite code, fetched once per account. */
export function myInviteCode(uid: string | undefined): Promise<string | null> {
  if (!uid) return Promise.resolve(null);
  if (mine?.uid !== uid) {
    mine = {
      uid,
      code: api<{ code: string }>("/referrals/my-code").then((r) => r.code || null, () => { mine = null; return null; }),
    };
  }
  return mine.code;
}

export function dropShareUrl(id: string, medium: ShareMedium, code?: string | null): string {
  const q = new URLSearchParams({ utm_source: "share", utm_medium: medium, utm_campaign: "drop" });
  if (code) q.set("r", code);
  return `${window.location.origin}/drop/${id}?${q}`;
}

export function shareTarget(medium: "whatsapp" | "telegram" | "x", url: string): string {
  const u = encodeURIComponent(url);
  if (medium === "whatsapp") return `https://wa.me/?text=${u}`;
  if (medium === "telegram") return `https://t.me/share/url?url=${u}`;
  return `https://x.com/intent/post?url=${u}`;
}

const clean = (v: string | null) => (v || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20);

/** Keeps an invite code from ?r= (or ?ref= on /join) for 30 days, so it survives the whole visit. */
export function rememberInvite(): void {
  const q = new URLSearchParams(window.location.search);
  const code = clean(q.get("r") || (location.pathname.startsWith("/join") ? q.get("ref") : null));
  if (!code) return;
  try { localStorage.setItem(INVITE_KEY, JSON.stringify({ code, at: Date.now() })); } catch { /* private mode */ }
}

export function storedInvite(): string {
  try {
    const v = JSON.parse(localStorage.getItem(INVITE_KEY) || "null") as { code?: string; at?: number } | null;
    if (v?.code && Date.now() - (v.at || 0) < INVITE_DAYS * 86_400_000) return clean(v.code);
  } catch { /* ignore */ }
  return "";
}

/** A ready caption for posting a drop's video or photos on Instagram or TikTok (they can't be pre-filled). */
export function socialCaption(p: { content?: string | null; sensitivity?: string | null; kind?: string | null }): string {
  const first = (p.content || "").split("\n").map((l) => l.trim()).find(Boolean) || "";
  const safe = p.sensitivity !== "mature" && p.kind !== "hookup";
  const line = safe && first ? (first.length > 110 ? `${first.slice(0, 107).trimEnd()}…` : first) : "Some things only get said anonymously.";
  return [line, "Anonymous confessions, no name, no face. Say yours on Anonixx.", "#confessions #anonymous #unsent #latenightthoughts"].join("\n\n");
}

/** The drop's own words, for posting by hand. Only Telegram gets a link; elsewhere it lives in our bio. */
export function handCaption(words: string, app: string): string {
  const text = words.trim();
  if (app === "telegram") return `${text}\n\nanonixx.com`.trim();
  const limit = app === "x" ? 280 : 2000;
  const letters = [...text];
  return letters.length <= limit ? text : `${letters.slice(0, limit - 1).join("").trimEnd()}…`;
}
