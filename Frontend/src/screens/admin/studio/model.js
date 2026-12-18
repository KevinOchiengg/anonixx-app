/** Post Studio state, same shape as the website's components/admin/studio/model.ts so drafts open on
 * either. Media `url` plays here (a local file, or the uploaded copy for a draft); `remote` is the
 * uploaded copy once there is one. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL } from '../../../config/api';

// An affiliate offer: the post runs as a "Sponsored" ad whose button opens the shop.
export const blankOffer = () => ({
  on: false, shop: '', link: '', price: '', cta: '', interests: [], adult: false, commission: '', currency: 'USD', until: '',
});

export const blank = (format = 'video') => ({
  format, media: [], clip: null, photos: [], photoSeconds: 0, layers: [], volume: 1, sound: null, coverAt: 0,
  text: '', question: '', options: ['', ''], mature: false, audience: '', share: true, guestPreview: false,
  promo: '', promoHours: 24, laterAt: '', offer: blankOffer(),
});

export const OFFER_CTAS = ['Shop now', 'Order now', 'Get the deal', 'Learn more'];
export const offerCta = (o) => o.cta || (o.shop.trim() ? `See it on ${o.shop.trim()}`.slice(0, 40) : 'Shop now');
export const validLink = (url) => /^https:\/\/[^\s/]+\.[^\s]+$/.test((url || '').trim());
export const OFFER_RUNS = [['', 'Until paused'], [1, '1 day'], [7, '7 days'], [30, '30 days']];

export const uid = () => Math.random().toString(36).slice(2, 10);
export const clipLength = (c) => (c ? c.end - c.start : 0);
export const mediaOf = (s, id) => s.media.find((m) => m.id === id);

export const WORD_STICKERS = ['No names', 'Tonight', 'Confession', 'Plot twist', "Don't judge", '18+', 'Real story', 'Part 2?'];
export const PROMO_HOURS = [[6, '6 hours'], [24, '1 day'], [72, '3 days'], [168, '7 days']];
export const PAID_PRICES = [20, 50, 100, 200];
export const PAID_PREVIEW_SECONDS = 3;
export const MAX_TEXT = 900;
export const MAX_PHOTOS = 9;

export async function authed(path, { method = 'GET', body, form, headers = {} } = {}) {
  const token = await AsyncStorage.getItem('token');
  const res = await fetch(`${API_BASE_URL}/api/v1${path}`, {
    method: body || form ? (method === 'GET' ? 'POST' : method) : method,
    headers: { ...headers, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: form || (body ? JSON.stringify(body) : undefined),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data?.detail === 'string' ? data.detail : `Something went wrong (${res.status}).`);
  return data;
}
