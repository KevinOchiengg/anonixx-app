/** Drop share links: tagged so the Visitors page shows shares as a source, with the sharer's
 * invite code (?r=) so a friend who joins later still credits them. Web twin: Web/lib/shareLink.ts. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL } from '../config/api';

/** Temporary WhatsApp button on the feed rail, while traffic grows. Set to false to remove it. */
export const QUICK_WHATSAPP = true;

let mine = { token: null, code: null };

/** The signed-in person's invite code, fetched once per sign-in. */
export async function myInviteCode() {
  const token = await AsyncStorage.getItem('token').catch(() => null);
  if (!token) return null;
  if (mine.token === token && mine.code) return mine.code;
  try {
    const res = await fetch(`${API_BASE_URL}/api/v1/referrals/my-code`, { headers: { Authorization: `Bearer ${token}` } });
    const data = res.ok ? await res.json() : null;
    mine = { token, code: data?.code || null };
    return mine.code;
  } catch {
    return null;
  }
}

export function dropShareUrl(id, medium, code) {
  const q = `utm_source=share&utm_medium=${medium}&utm_campaign=drop${code ? `&r=${encodeURIComponent(code)}` : ''}`;
  return `https://anonixx.com/drop/${id}?${q}`;
}


const INVITE_KEY = 'anx_invite';
const INVITE_DAYS = 30;
const clean = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);

/** Keeps an invite code from an opened link (?r=) for 30 days, for sign-up. */
export function rememberInvite(code) {
  const c = clean(code);
  if (c) AsyncStorage.setItem(INVITE_KEY, JSON.stringify({ code: c, at: Date.now() })).catch(() => {});
}

export async function storedInvite() {
  try {
    const v = JSON.parse((await AsyncStorage.getItem(INVITE_KEY)) || 'null');
    if (v?.code && Date.now() - (v.at || 0) < INVITE_DAYS * 86400000) return clean(v.code);
  } catch {}
  return '';
}

/** A ready caption for posting a drop's video or photos on Instagram or TikTok (they can't be pre-filled). */
export function socialCaption(p) {
  const first = (p.content || "").split("\n").map((l) => l.trim()).find(Boolean) || "";
  const safe = p.sensitivity !== "mature" && p.kind !== "hookup";
  const line = safe && first ? (first.length > 110 ? `${first.slice(0, 107).trimEnd()}…` : first) : "Some things only get said anonymously.";
  return [line, "Anonymous confessions, no name, no face. Say yours on Anonixx.", "#confessions #anonymous #unsent #latenightthoughts"].join("\n\n");
}

/** The drop's own words, for posting by hand. Only Telegram gets a link; elsewhere it lives in our bio. */
export function handCaption(words, app) {
  const text = words.trim();
  if (app === 'telegram') return `${text}\n\nanonixx.com`.trim();
  const limit = app === 'x' ? 280 : 2000;
  const letters = [...text];
  return letters.length <= limit ? text : `${letters.slice(0, limit - 1).join('').trimEnd()}…`;
}
