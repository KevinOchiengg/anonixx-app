/** Knocks, like friend requests. Received: who knocked, Accept or Decline. Sent: who you knocked
 * and where it stands (held coins come back unless they accept). Optional { targetType, targetId }
 * narrows Received to one post; { inTab } when shown as the Requests tab; `embedded` renders it
 * inside the Rooms tab (no screen header). Web twin: the Knocks tab in Web/components/InboxPage.tsx. */
import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, ActivityIndicator, FlatList, RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { T } from '../../utils/colorTokens';
import { rs, rf, rp, SPACING, FONT, RADIUS, HIT_SLOP } from '../../utils/responsive';
import DropScreenHeader from '../../components/drops/DropScreenHeader';
import { useToast } from '../../components/ui/Toast';
import { useSocket } from '../../context/SocketContext';
import { useUnread } from '../../context/UnreadContext';
import { API_BASE_URL } from '../../config/api';
import AuthorAvatar from '../../components/common/AuthorAvatar';

// "2m ago", "3h ago", "Tue 4 Nov": when a knock was sent.
function ago(iso) {
  const t = new Date(iso).getTime();
  if (!t) return '';
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  if (m < 60 * 24) return `${Math.round(m / 60)}h ago`;
  return new Date(t).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
}

// What a sent knock's status means, in one line.
const SENT_STATUS = {
  pending:   'Waiting for them to accept',
  accepted:  'Accepted',
  declined:  'Not accepted · coins back',
  expired:   'No answer · coins back',
  cancelled: 'Cancelled · coins back',
};

async function call(path, method = 'GET') {
  const token = await AsyncStorage.getItem('token');
  const res = await fetch(`${API_BASE_URL}/api/v1${path}`, { method, headers: { Authorization: `Bearer ${token}` } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data?.detail === 'string' ? data.detail : 'Something went wrong. Try again.');
  return data;
}

function Person({ name, avatar, seed, gender, meta, onPress, children }) {
  return (
    <View style={s.row}>
      <TouchableOpacity style={s.who} onPress={onPress} disabled={!onPress} activeOpacity={0.8}>
        <View style={s.ava}><AuthorAvatar uri={avatar} seed={seed} name={name} gender={gender} /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.name} numberOfLines={1}>{name || 'Anonymous'}</Text>
          <Text style={s.meta} numberOfLines={1}>{meta}</Text>
        </View>
      </TouchableOpacity>
      <View style={s.acts}>{children}</View>
    </View>
  );
}

export default function UnlockRequestsScreen({ route, navigation, embedded = false }) {
  const { targetType, targetId, inTab, view: startView } = route?.params ?? {};
  const { showToast } = useToast();
  const { socketService } = useSocket();
  const { refreshUnread } = useUnread() || {};

  const [received, setReceived] = useState([]);
  const [sent, setSent] = useState([]);
  const [view, setView] = useState(startView === 'sent' ? 'sent' : 'in');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(null);

  const load = useCallback(async () => {
    try {
      const qs = targetType && targetId
        ? `?target_type=${encodeURIComponent(targetType)}&target_id=${encodeURIComponent(targetId)}`
        : '';
      const [inc, out] = await Promise.all([call(`/unlock-requests/incoming${qs}`), call('/unlock-requests/sent').catch(() => null)]);
      setReceived(inc?.requests || []);
      if (out) setSent(out.requests || []);
    } catch {
      showToast({ type: 'error', message: 'Could not load knocks.' });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [targetType, targetId, showToast]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { refreshUnread?.(); }, [received, refreshUnread]);
  useEffect(() => navigation.addListener('focus', load), [navigation, load]);
  useEffect(() => {
    if (!socketService) return;
    const events = ['unlock_request_received', 'unlock_request_cancelled', 'unlock_request_accepted', 'unlock_request_declined'];
    events.forEach((e) => socketService.on?.(e, load));
    return () => events.forEach((e) => socketService.off?.(e, load));
  }, [socketService, load]);

  const act = useCallback(async (id, path, done) => {
    setBusy(id);
    try { done(await call(path, 'POST')); } catch (e) { showToast({ type: 'warning', message: e.message }); } finally { setBusy(null); }
  }, [showToast]);

  const accept = (r) => act(r.id, `/unlock-requests/${r.id}/accept`, (d) => {
    setReceived((p) => p.filter((x) => x.id !== r.id));
    if (d.connection_id) navigation.navigate('DropChat', { connectionId: d.connection_id });
  });
  const decline = (r) => act(r.id, `/unlock-requests/${r.id}/decline`, () => setReceived((p) => p.filter((x) => x.id !== r.id)));
  const cancel = (r) => act(r.id, `/unlock-requests/${r.id}/cancel`, () => load());

  const refresh = <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={T.primary} colors={[T.primary]} />;
  const pendingSent = sent.filter((r) => r.status === 'pending').length;
  const Root = embedded ? View : SafeAreaView;

  return (
    <Root style={s.root} {...(embedded ? {} : { edges: inTab ? ['top'] : undefined })}>
      {!embedded && <DropScreenHeader title="Knocks" navigation={navigation} hideBack={inTab} />}

      {!targetId && (
        <View style={s.segs}>
          {[['in', `Received${received.length ? ` · ${received.length}` : ''}`], ['sent', `Sent${pendingSent ? ` · ${pendingSent}` : ''}`]].map(([key, label]) => (
            <TouchableOpacity key={key} style={[s.seg, view === key && s.segOn]} onPress={() => setView(key)} activeOpacity={0.85}>
              <Text style={[s.segText, view === key && s.segTextOn]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {loading ? (
        <View style={s.centered}><ActivityIndicator color={T.primary} /></View>
      ) : view === 'in' ? (
        <FlatList
          data={received}
          keyExtractor={(r) => r.id}
          contentContainerStyle={s.list}
          refreshControl={refresh}
          ListEmptyComponent={(
            <View style={s.centered}>
              <Text style={s.emptyTitle}>No knocks yet</Text>
              <Text style={s.emptyText}>Post something tonight. Knocks land here.</Text>
            </View>
          )}
          renderItem={({ item: r }) => (
            <Person
              name={r.requester_anonymous_name}
              avatar={r.requester_avatar_url}
              seed={r.requester_id}
              gender={r.requester_gender}
              meta={`Knocked ${ago(r.created_at)}`}
              onPress={r.requester_id ? () => navigation.navigate('Room', { userId: r.requester_id }) : null}
            >
              {busy === r.id ? <ActivityIndicator color={T.primary} size="small" /> : (
                <>
                  <TouchableOpacity style={s.ghost} onPress={() => decline(r)} hitSlop={HIT_SLOP}><Text style={s.ghostText}>Decline</Text></TouchableOpacity>
                  <TouchableOpacity style={s.solid} onPress={() => accept(r)} hitSlop={HIT_SLOP}><Text style={s.solidText}>Accept</Text></TouchableOpacity>
                </>
              )}
            </Person>
          )}
        />
      ) : (
        <FlatList
          data={sent}
          keyExtractor={(r) => r.id}
          contentContainerStyle={s.list}
          refreshControl={refresh}
          ListEmptyComponent={(
            <View style={s.centered}>
              <Text style={s.emptyTitle}>No knocks sent</Text>
              <Text style={s.emptyText}>Found someone you can't stop thinking about? Knock.</Text>
            </View>
          )}
          renderItem={({ item: r }) => (
            <Person
              name={r.owner_anonymous_name}
              avatar={r.owner_avatar_url}
              seed={r.owner_id}
              gender={r.owner_gender}
              meta={SENT_STATUS[r.status] || r.status}
              onPress={r.owner_id ? () => navigation.navigate('Room', { userId: r.owner_id }) : null}
            >
              {busy === r.id ? <ActivityIndicator color={T.primary} size="small" /> : r.status === 'pending' ? (
                <TouchableOpacity style={s.ghost} onPress={() => cancel(r)} hitSlop={HIT_SLOP}><Text style={s.ghostText}>Cancel</Text></TouchableOpacity>
              ) : r.status === 'accepted' && r.connection_id ? (
                <TouchableOpacity style={s.solid} onPress={() => navigation.navigate('DropChat', { connectionId: r.connection_id })} hitSlop={HIT_SLOP}><Text style={s.solidText}>Chat</Text></TouchableOpacity>
              ) : null}
            </Person>
          )}
        />
      )}
    </Root>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: SPACING.xl, paddingTop: rp(60) },
  emptyTitle: { color: T.text, fontSize: rf(18), fontFamily: 'DMSans-Bold', textAlign: 'center', marginBottom: rp(6) },
  emptyText: { color: T.textSecondary, fontSize: FONT.sm, textAlign: 'center', lineHeight: FONT.sm * 1.5 },
  segs: { flexDirection: 'row', gap: rp(8), paddingHorizontal: SPACING.md, paddingTop: rp(8) },
  seg: { paddingHorizontal: rp(14), paddingVertical: rp(7), borderRadius: 999, borderWidth: 1, borderColor: T.border },
  segOn: { backgroundColor: T.primary, borderColor: T.primary },
  segText: { color: T.textSecondary, fontSize: FONT.xs, fontWeight: '600' },
  segTextOn: { color: '#fff' },
  list: { padding: SPACING.md, flexGrow: 1 },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: rp(10), padding: rp(12), marginBottom: rp(8),
    borderRadius: RADIUS.lg, backgroundColor: T.surface, borderWidth: 1, borderColor: T.border,
  },
  who: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: rp(12) },
  ava: { width: rs(46), height: rs(46), borderRadius: rs(23), overflow: 'hidden', backgroundColor: T.surfaceAlt },
  name: { fontFamily: 'DMSans-Bold', fontSize: rf(15), color: T.text },
  meta: { fontSize: rf(12), color: T.textSecondary, marginTop: rp(2) },
  acts: { flexDirection: 'row', alignItems: 'center', gap: rp(8) },
  ghost: { paddingHorizontal: rp(12), paddingVertical: rp(8), borderRadius: RADIUS.md, borderWidth: 1, borderColor: T.borderStrong },
  ghostText: { color: T.textSecondary, fontSize: FONT.xs, fontWeight: '700' },
  solid: { paddingHorizontal: rp(14), paddingVertical: rp(8), borderRadius: RADIUS.md, backgroundColor: T.primary },
  solidText: { color: '#fff', fontSize: FONT.xs, fontWeight: '800' },
});
