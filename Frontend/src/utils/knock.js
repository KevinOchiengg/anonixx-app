/** Knock (web twin: Web/components/KnockPay.tsx). Holds the Link Up fee and puts the knock on their
 * list; Let in opens the chat, a pass or no answer in 7 days returns the coins. Short on coins it
 * sends them to Coins, which sends the knock once the top-up lands. Backend: POST /unlock-requests. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL } from '../config/api';
import store from '../store';
import { updateUser } from '../store/slices/authSlice';
import { confirm } from './confirm';

export const LINKUP_COST = 6;

/** The open chat with this person, if you're already linked up (signed out: null). */
export async function linkedChat(userId) {
  if (!userId) return null;
  try {
    const token = await AsyncStorage.getItem('token');
    if (!token) return null;
    const res = await fetch(`${API_BASE_URL}/api/v1/chat-profile/${userId}/knock-target`, { headers: { Authorization: `Bearer ${token}` } });
    return res.ok ? (await res.json()).connection_id || null : null;
  } catch {
    return null;
  }
}

/** Returns { connectionId } | { pending, already } | { short: true } | { ageGate: true } | { error }. */
export async function payIn(postId, viaProfile = false) {
  try {
    const token = await AsyncStorage.getItem('token');
    const res = await fetch(`${API_BASE_URL}/api/v1/unlock-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ target_type: 'drop', target_id: postId, payment_method: 'coins', ...(viaProfile ? { via_profile: true } : {}) }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.connection_id) return { connectionId: data.connection_id, fresh: !data.already_unlocked };
    if (res.ok && data.status === 'pending') return { pending: true, already: !!data.already };
    const code = data?.detail?.code;
    if (code === 'coins_short') return { short: true, cost: data.detail.cost };
    if (code === 'age_verification_required') return { ageGate: true };
    return { error: typeof data?.detail === 'string' ? data.detail : data?.detail?.message || 'Could not link up right now.' };
  } catch {
    return { error: "Can't reach Anonixx right now. Check your connection." };
  }
}

/** The Link Up coin details: one wording for every way in (card, avatar, comment). */
export function knockCopy(post) {
  const { auth, coins } = store.getState();
  const cost = auth.user?.is_premium ? 0 : LINKUP_COST;
  const name = post.anonymous_name || 'them';
  return {
    title: `Link up with ${name}?`,
    icon: 'coins',
    message: cost
      ? `Your knock goes to ${name}. If they don't let you in within 7 days, your coins come back.`
      : `Free for you. Your knock goes to ${name}.`,
    rows: cost
      ? [
        { label: 'Link Up', value: `${cost} coins`, highlight: true },
        { label: 'Your balance', value: `${coins.balance ?? 0} coins` },
      ]
      : [],
    confirmLabel: cost ? `Knock · ${cost} coins` : 'Knock',
  };
}

/** After payIn: into the chat, a sent notice, or Coins / the age check first. */
export function settleKnock(navigation, post, r, showToast) {
  const who = post.anonymous_name || 'They';
  if (r.connectionId) navigation.navigate('DropChat', { connectionId: r.connectionId, linkedUp: !!r.fresh });
  else if (r.pending) showToast?.({ type: 'success', message: r.already ? `Already sent. Waiting for ${who} to answer.` : `Knock sent. ${who} decides. No answer in 7 days, your coins come back.` });
  else if (r.short) navigation.navigate('Coins', { knockFor: { id: post.id, name: post.anonymous_name || null, cost: r.cost || LINKUP_COST, viaProfile: !!post.kind && post.kind !== 'hookup' } });
  else if (r.ageGate) confirmAge(navigation, post, showToast);
  else showToast?.({ type: 'warning', message: r.error });
}

/** 18+ once, in one tap, then the knock goes. */
async function confirmAge(navigation, post, showToast) {
  const ok = await confirm({
    title: 'Adults only', icon: 'coins',
    message: "Confirm you're 18 or older and agree to the Terms to knock.",
    confirmLabel: "I'm 18+",
  });
  if (!ok) return;
  try {
    const token = await AsyncStorage.getItem('token');
    const res = await fetch(`${API_BASE_URL}/api/v1/users/me/verify-age`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ adult_confirmed: true }),
    });
    if (!res.ok) throw new Error();
    store.dispatch(updateUser({ age_verified: true }));
  } catch {
    showToast?.({ type: 'warning', message: "Couldn't confirm your age. Try again." });
    return;
  }
  settleKnock(navigation, post, await payIn(post.id, !!post.kind && post.kind !== 'hookup'), showToast);
}

/** Tap Knock: confirm, then pay and settle. */
export async function knockIn(navigation, post, showToast) {
  if (!(await confirm(knockCopy(post)))) return;
  settleKnock(navigation, post, await payIn(post.id, !!post.kind && post.kind !== 'hookup'), showToast);
}
