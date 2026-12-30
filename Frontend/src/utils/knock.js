/** Knock (web twin: Web/components/KnockPay.tsx). Holds the Link Up fee and puts the knock on their
 * list; Let in opens the chat, a pass or no answer in 7 days returns the coins. Short on coins it
 * sends them to Coins, which sends the knock once the top-up lands. Backend: POST /unlock-requests. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL } from '../config/api';
import store from '../store';
import { confirm } from './confirm';
import { markKnocked } from './knocked';
import { canAskPush, markPushAsked, turnOnPush } from './pushAsk';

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

/** `kind: 'person'`: a knock on someone with no drop, so `id` is their user id.
 * Returns { connectionId } | { pending, already } | { short: true } | { error }. */
export async function payIn({ id, kind }) {
  const person = kind === 'person';
  const viaProfile = !person && !!kind && kind !== 'hookup';
  try {
    const token = await AsyncStorage.getItem('token');
    const res = await fetch(`${API_BASE_URL}/api/v1/unlock-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ target_type: person ? 'user' : 'drop', target_id: id, payment_method: 'coins', ...(viaProfile ? { via_profile: true } : {}) }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.connection_id) return { connectionId: data.connection_id, fresh: !data.already_unlocked };
    if (res.ok && data.status === 'pending') return { pending: true, already: !!data.already };
    const code = data?.detail?.code;
    if (code === 'coins_short') return { short: true, cost: data.detail.cost };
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

async function knockSent(navigation, post, who, already) {
  markKnocked(post.id);
  const premium = store.getState().auth.user?.is_premium;
  const ask = !already && await canAskPush();
  if (ask) markPushAsked();
  const yes = await confirm({
    title: already ? 'Already sent.' : 'Knock sent.',
    message: already ? `Waiting for ${who} to answer.` : premium ? `${who} decides.` : `${who} decides. No answer in 7 days, your coins come back.`,
    icon: 'sent',
    tone: 'success',
    confirmLabel: ask ? 'Tell me when they answer' : 'See my knocks',
    cancelLabel: 'Done',
  });
  if (yes && ask) await turnOnPush();
  else if (yes) navigation.navigate('UnlockRequestsScreen', { view: 'sent' });
}

/** After payIn: into the chat, a sent notice, or Coins / the age check first. */
export function settleKnock(navigation, post, r, showToast) {
  const who = post.anonymous_name || 'They';
  if (r.connectionId) navigation.navigate('DropChat', { connectionId: r.connectionId, linkedUp: !!r.fresh });
  else if (r.pending) knockSent(navigation, post, who, r.already);
  else if (r.short) navigation.navigate('Coins', { knockFor: { id: post.id, name: post.anonymous_name || null, cost: r.cost || LINKUP_COST, kind: post.kind || null } });
  else showToast?.({ type: 'warning', message: r.error });
}

/** Tap Knock: confirm, then pay and settle. */
export async function knockIn(navigation, post, showToast) {
  if (!(await confirm(knockCopy(post)))) return;
  settleKnock(navigation, post, await payIn(post), showToast);
}
