/** Post Studio state, same shape as the website's components/admin/studio/model.ts so drafts open on
 * either. Media `url` plays here (a local file, or the uploaded copy for a draft); `remote` is the
 * uploaded copy once there is one. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL } from '../../../config/api';
import { clipLength } from '../../../utils/videoEdit';

export const blank = (format = 'video') => ({
  format, media: [], clips: [], photos: [], photoSeconds: 0, layers: [], filter: 'none', volume: 1,
  voice: null, sound: null, coverAt: 0, text: '', question: '', options: ['', ''],
  mature: false, share: false, guestPreview: false, promo: '', promoHours: 24, laterAt: '',
});

export const uid = () => Math.random().toString(36).slice(2, 10);
export const totalLength = (clips) => clips.reduce((n, c) => n + clipLength(c), 0);

export const STICKERS = ['🔥', '💋', '😈', '🤫', '👀', '💦', '🍑', '🥀', '❤️‍🔥', '😮‍💨', '🫦', '🌙', '🖤', '🙈', '💔', '✨'];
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
