/** Admin home: what needs you, today's numbers, every admin page in groups with search, then the numbers. */
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ArrowLeft, BadgeCheck, Users, Flag, TrendingUp, Megaphone, AlertTriangle, FileText, MessageCircle, RotateCcw, Search, HeartHandshake, Sparkles, Activity, Eye, Bot, Plus, Check, SquarePen } from 'lucide-react-native';

import { rs, rf, rp, SPACING, FONT, RADIUS, HIT_SLOP } from '../../utils/responsive';
import { useToast } from '../../components/ui/Toast';
import { API_BASE_URL } from '../../config/api';
import T from '../../utils/theme';

const REVENUE_POLL_MS = 5000;

// Every admin screen, grouped as on the website's side menu.
const PAGES = [
  { group: 'Content', route: 'Studio', label: 'Post a drop', Icon: SquarePen },
  { group: 'Content', route: 'AdminPosts', label: 'Posts', Icon: FileText },
  { group: 'Content', route: 'AdminSearch', label: 'Search tools', Icon: Search },
  { group: 'Content', route: 'AdminCaptionAi', label: 'AI captions', Icon: Sparkles, superOnly: true },
  { group: 'Content', route: 'AdminControl', label: 'Control room', Icon: Bot, superOnly: true },
  { group: 'Safety', route: 'AdminMediaReview', label: 'Photos & videos', Icon: Eye, need: 'media' },
  { group: 'Safety', route: 'AdminModeration', label: 'Moderation', Icon: Flag, need: 'reports' },
  { group: 'Safety', route: 'AdminDeceptionReports', label: 'Deception reports', Icon: AlertTriangle },
  { group: 'Safety', route: 'AdminRefunds', label: 'Refunds', Icon: RotateCcw, need: 'refunds', withRole: true },
  { group: 'People', route: 'AdminUsers', label: 'Users', Icon: Users, withRole: true },
  { group: 'People', route: 'AdminSupport', label: 'Support', Icon: MessageCircle, need: 'chats' },
  { group: 'People', route: 'AdminLinkups', label: 'Link ups', Icon: HeartHandshake, superOnly: true },
  { group: 'People', route: 'AdminLive', label: 'Live now', Icon: Activity, superOnly: true },
  { group: 'Money & growth', route: 'AdminAds', label: 'Ads', Icon: Megaphone, superOnly: true },
  { group: 'Money & growth', route: 'AdminAdvertisers', label: 'Advertisers', Icon: BadgeCheck, superOnly: true },
];
const GROUPS = ['Content', 'Safety', 'People', 'Money & growth'];

const NEEDS = [
  { key: 'media', label: 'Photos & videos to check', sub: 'Waiting for a look', route: 'AdminMediaReview' },
  { key: 'reports', label: 'Reports', sub: 'Flagged posts and fake profiles', route: 'AdminModeration' },
  { key: 'chats', label: 'Support chats', sub: 'Unread', route: 'AdminSupport' },
  { key: 'refunds', label: 'Refunds', sub: 'Waiting for a decision', route: 'AdminRefunds' },
];

const StatCard = React.memo(({ label, value, sub }) => (
  <View style={s.statCard}>
    <Text style={s.statValue}>{value}</Text>
    <Text style={s.statLabel}>{label}</Text>
    {sub ? <Text style={s.statSub}>{sub}</Text> : null}
  </View>
));

// Smart feed vs the old one (GET /admin/feed-ab, backend utils/ranker.py), as on the web overview.
const FEED_TEST_MIN = 100;
const FEED_TEST_ROWS = [
  ['minutes_per_viewer_day', 'Minutes watched a day'],
  ['drops_per_viewer_day', 'Drops seen a day'],
  ['active_days_per_viewer', 'Days they came back'],
  ['viewers', 'Viewers'],
];

const FeedTestCard = ({ authHeaders }) => {
  const [days, setDays] = useState(7);
  const [d, setD] = useState(null);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/v1/admin/feed-ab?days=${days}`, { headers: await authHeaders() });
        if (res.ok && live) setD(await res.json());
      } catch { /* offline */ }
    })();
    return () => { live = false; };
  }, [days, authHeaders]);
  const old = d?.groups?.old;
  const fresh = d?.groups?.new;
  const enough = (old?.viewers ?? 0) >= FEED_TEST_MIN && (fresh?.viewers ?? 0) >= FEED_TEST_MIN;
  const watch = old?.minutes_per_viewer_day && fresh
    ? Math.round(((fresh.minutes_per_viewer_day - old.minutes_per_viewer_day) / old.minutes_per_viewer_day) * 100)
    : null;
  const verdict = !enough ? `Too early: needs ${FEED_TEST_MIN}+ viewers on each side.`
    : watch > 0 ? `Smart feed winning: watch time +${watch}%.`
    : watch < 0 ? `Old feed winning: watch time ${watch}%.` : 'Tied.';
  return (
    <View style={s.testCard}>
      <View style={s.testHead}>
        <Text style={[s.navCardTitle, { flex: 1 }]}>Feed test</Text>
        {[7, 30].map((r) => (
          <TouchableOpacity key={r} onPress={() => setDays(r)} style={[s.testSeg, days === r && s.testSegOn]} hitSlop={HIT_SLOP}>
            <Text style={[s.testSegText, days === r && s.testSegTextOn]}>{r}d</Text>
          </TouchableOpacity>
        ))}
      </View>
      {!d ? <ActivityIndicator color={T.primary} /> : !old && !fresh ? <Text style={s.navCardDesc}>No feed visits yet.</Text> : (
        <>
          <Text style={[s.navCardDesc, enough && watch > 0 && { color: '#10B981' }]}>{verdict}</Text>
          <View style={s.testRow}><Text style={[s.testCell, s.testLabel]} /><Text style={s.testCol}>Old</Text><Text style={s.testCol}>Smart</Text></View>
          {FEED_TEST_ROWS.map(([k, label]) => (
            <View key={k} style={s.testRow}>
              <Text style={[s.testCell, s.testLabel]}>{label}</Text>
              <Text style={s.testCell}>{old?.[k] ?? '—'}</Text>
              <Text style={s.testCell}>{fresh?.[k] ?? '—'}</Text>
            </View>
          ))}
        </>
      )}
    </View>
  );
};

export default function AdminDashboardScreen({ navigation }) {
  const { showToast } = useToast();
  const [stats, setStats]     = useState(null);
  const [revenue, setRevenue] = useState(null);
  const [role, setRole]       = useState({ is_super_admin: false });
  const [loading, setLoading] = useState(true);
  const [needs, setNeeds]     = useState(null);
  const [q, setQ]             = useState('');
  const pollRef = useRef(null);

  const authHeaders = useCallback(async () => {
    const token = await AsyncStorage.getItem('token');
    return { Authorization: `Bearer ${token}` };
  }, []);

  const loadStats = useCallback(async (silent = false) => {
    try {
      const headers = await authHeaders();
      const [statsRes, revRes, meRes, needsRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/v1/admin/stats`, { headers }),
        fetch(`${API_BASE_URL}/api/v1/admin/revenue`, { headers }),
        fetch(`${API_BASE_URL}/api/v1/admin/me`, { headers }),
        fetch(`${API_BASE_URL}/api/v1/admin/needs-you`, { headers }),
      ]);
      if (statsRes.status === 403) {
        showToast({ type: 'error', message: 'Admin access required.' });
        navigation.goBack();
        return;
      }
      if (statsRes.ok) setStats(await statsRes.json());
      if (revRes.ok) setRevenue(await revRes.json());
      if (meRes.ok) setRole(await meRes.json());
      if (needsRes.ok) setNeeds(await needsRes.json());
    } catch {
      if (!silent) showToast({ type: 'error', message: 'Could not load dashboard.' });
    } finally {
      if (!silent) setLoading(false);
    }
  }, [authHeaders, showToast, navigation]);

  useEffect(() => {
    loadStats(false);
    pollRef.current = setInterval(() => loadStats(true), REVENUE_POLL_MS);
    return () => clearInterval(pollRef.current);
  }, [loadStats]);

  if (loading) {
    return (
      <SafeAreaView style={[s.safe, s.centered]} edges={['top', 'left', 'right']}>
        <ActivityIndicator color={T.primary} size="large" />
      </SafeAreaView>
    );
  }

  const open = (p) => navigation.navigate(p.route, p.withRole ? { isSuper: !!role.is_super_admin } : undefined);
  const term = q.trim().toLowerCase();
  const pages = PAGES.filter((p) => (!p.superOnly || role.is_super_admin) && (!term || p.label.toLowerCase().includes(term) || p.group.toLowerCase().includes(term)));
  const cards = NEEDS.filter((c) => needs?.[c.key] != null);
  const quiet = needs ? [needs.failed ? `${needs.failed} failed post${needs.failed === 1 ? '' : 's'}` : null, needs.alerts ? `${needs.alerts} system alert${needs.alerts === 1 ? '' : 's'}` : null].filter(Boolean) : [];

  return (
    <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={HIT_SLOP} style={s.backBtn} accessibilityLabel="Back">
          <ArrowLeft size={rs(20)} color={T.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={s.kicker}>{role.is_super_admin ? 'Super admin' : 'Admin'}</Text>
          <Text style={s.title}>Needs you</Text>
        </View>
      </View>
      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View style={s.search}>
          <Search size={rs(18)} color={T.textSecondary} />
          <TextInput value={q} onChangeText={setQ} placeholder="Find a page" placeholderTextColor={T.textMuted} style={s.searchInput}
            returnKeyType="search" accessibilityLabel="Find a page" />
        </View>

        {term ? null : (
          <>
            <View style={s.needGrid}>
              {cards.map((c) => {
                const v = needs[c.key] || 0;
                return (
                  <TouchableOpacity key={c.key} style={s.need} onPress={() => open(PAGES.find((p) => p.route === c.route))} activeOpacity={0.85}>
                    <Text style={[s.needValue, !v && { color: T.textSecondary }]}>{v}</Text>
                    <Text style={s.needLabel}>{c.label}</Text>
                    <Text style={s.needSub}>{v ? c.sub : 'All clear'}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <View style={s.clearRow}>
              {quiet.length ? <AlertTriangle size={rs(16)} color={T.warn} /> : <Check size={rs(16)} color="#34d399" strokeWidth={2.4} />}
              <Text style={s.clearText}>{quiet.length ? `${quiet.join(' and ')}. See them on the website.` : 'Failed posts and system alerts: all clear'}</Text>
            </View>
            {needs?.today ? (
              <View style={s.today}>
                {[['Active today', needs.today.active], ['Sign-ups', needs.today.signups], ['Drops', needs.today.drops]].map(([l, v]) => (
                  <View key={l} style={s.todayCell}><Text style={s.todayLabel}>{l}</Text><Text style={s.todayValue}>{v}</Text></View>
                ))}
              </View>
            ) : null}
          </>
        )}

        {GROUPS.map((g) => {
          const list = pages.filter((p) => p.group === g);
          if (!list.length) return null;
          return (
            <View key={g} style={s.group}>
              <Text style={s.groupTitle}>{g}</Text>
              <View style={s.tiles}>
                {list.map((p) => {
                  const badge = p.need ? needs?.[p.need] || 0 : 0;
                  return (
                    <TouchableOpacity key={p.route} style={s.tile} onPress={() => open(p)} activeOpacity={0.85} accessibilityLabel={badge ? `${p.label}, ${badge} waiting` : p.label}>
                      <p.Icon size={rs(18)} color={T.primary} />
                      <Text style={s.tileText} numberOfLines={1}>{p.label}</Text>
                      {badge ? <Text style={s.badge}>{badge > 99 ? '99+' : badge}</Text> : null}
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          );
        })}
        {term && !pages.length ? <Text style={s.clearText}>No page matches. More pages are on the website admin.</Text> : null}

        {term ? null : (
          <>
            <Text style={s.groupTitle}>Numbers</Text>
            <View style={s.revenueCard}>
              <View style={s.revenueTop}>
                <TrendingUp size={rs(16)} color={T.primary} />
                <Text style={s.revenueLabel}>Total revenue</Text>
                <View style={s.liveDot} />
              </View>
              <Text style={s.revenueValue}>${revenue?.total_usd?.toFixed(2) ?? '0.00'}</Text>
              {revenue?.by_method && Object.keys(revenue.by_method).length > 0 && (
                <View style={s.methodRow}>
                  {Object.entries(revenue.by_method).map(([method, data]) => (
                    <View key={method} style={s.methodChip}>
                      <Text style={s.methodChipText}>{method}: ${data.total_usd.toFixed(2)}</Text>
                    </View>
                  ))}
                </View>
              )}
            </View>
            <View style={s.statGrid}>
              <StatCard label="Total users" value={stats?.users?.total ?? 0} sub={`${stats?.users?.active_last_30d ?? 0} active (30d)`} />
              <StatCard label="Admins" value={stats?.users?.admins ?? 0} />
              <StatCard label="Banned" value={stats?.users?.banned ?? 0} />
              <StatCard label="Verified" value={stats?.users?.verified ?? 0} />
              <StatCard label="Total drops" value={stats?.content?.total_drops ?? 0} sub={`${stats?.content?.drops_today ?? 0} today`} />
              <StatCard label="Premium" value={stats?.users?.premium ?? 0} />
            </View>
            {role.is_super_admin ? <FeedTestCard authHeaders={authHeaders} /> : null}
          </>
        )}
      </ScrollView>
      <TouchableOpacity style={s.fab} onPress={() => navigation.navigate('Studio')} activeOpacity={0.9} accessibilityRole="button">
        <Plus size={rs(20)} color={T.background} strokeWidth={2.4} />
        <Text style={s.fabText}>Post a drop</Text>
      </TouchableOpacity>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  centered: { justifyContent: 'center', alignItems: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: rp(12), paddingHorizontal: SPACING.md, paddingTop: rp(8), paddingBottom: rp(4) },
  backBtn: { width: rs(44), height: rs(44), borderRadius: rs(22), alignItems: 'center', justifyContent: 'center', backgroundColor: T.surface },
  kicker: { fontSize: rf(12), color: T.textSecondary },
  title: { fontSize: rf(26), color: T.text, fontFamily: 'Fraunces-SemiBoldItalic' },
  content: { padding: SPACING.md, gap: SPACING.md, paddingBottom: rs(110) },
  search: { flexDirection: 'row', alignItems: 'center', gap: rp(10), height: rs(48), paddingHorizontal: rp(14), borderRadius: RADIUS.lg, backgroundColor: T.surface, borderWidth: 1, borderColor: T.border },
  searchInput: { flex: 1, color: T.text, fontSize: rf(15) },
  needGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: rp(10) },
  need: { width: '48%', flexGrow: 1, padding: SPACING.md, borderRadius: RADIUS.lg, backgroundColor: T.surface, gap: rp(4) },
  needValue: { fontSize: rf(30), fontFamily: 'DMSans-Bold', color: T.primary },
  needLabel: { fontSize: rf(14), fontFamily: 'DMSans-Bold', color: T.text },
  needSub: { fontSize: rf(12), color: T.textSecondary },
  clearRow: { flexDirection: 'row', alignItems: 'center', gap: rp(8) },
  clearText: { flex: 1, fontSize: rf(13), color: T.textSecondary },
  today: { flexDirection: 'row', gap: rp(8) },
  todayCell: { flex: 1, padding: rp(12), borderRadius: RADIUS.lg, borderWidth: 1, borderColor: T.border },
  todayLabel: { fontSize: rf(11), color: T.textSecondary },
  todayValue: { marginTop: rp(4), fontSize: rf(20), fontFamily: 'DMSans-Bold', color: T.text },
  group: { gap: rp(8) },
  groupTitle: { fontSize: rf(12), fontFamily: 'DMSans-Bold', letterSpacing: 0.8, textTransform: 'uppercase', color: T.textSecondary, marginTop: rp(4) },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: rp(8) },
  tile: { width: '48%', flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: rp(10), minHeight: rs(52), paddingHorizontal: rp(12), borderRadius: RADIUS.lg, backgroundColor: T.surface },
  tileText: { flex: 1, fontSize: rf(14), fontFamily: 'DMSans-SemiBold', color: T.text },
  badge: { minWidth: rs(24), paddingHorizontal: rp(6), paddingVertical: rp(2), borderRadius: 999, overflow: 'hidden', textAlign: 'center', backgroundColor: T.primary, color: T.background, fontSize: rf(12), fontFamily: 'DMSans-Bold' },
  fab: { position: 'absolute', left: SPACING.md, right: SPACING.md, bottom: SPACING.lg, height: rs(54), borderRadius: 999, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: rp(8), backgroundColor: T.primary },
  fabText: { color: T.background, fontSize: rf(16), fontFamily: 'DMSans-Bold' },

  revenueCard: {
    backgroundColor: T.surface, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: T.primaryBorder,
    padding: SPACING.md, gap: rp(8),
  },
  revenueTop: { flexDirection: 'row', alignItems: 'center', gap: rp(6) },
  revenueLabel: { flex: 1, fontSize: FONT.xs, color: T.textSecondary, textTransform: 'uppercase', letterSpacing: 1 },
  liveDot: { width: rs(6), height: rs(6), borderRadius: rs(3), backgroundColor: '#10B981' },
  revenueValue: { fontSize: rf(34), fontWeight: '800', color: T.text, fontFamily: 'PlayfairDisplay-Bold' },
  methodRow: { flexDirection: 'row', flexWrap: 'wrap', gap: rp(6), marginTop: rp(4) },
  methodChip: { backgroundColor: T.surfaceAlt, borderRadius: RADIUS.full, paddingHorizontal: rp(10), paddingVertical: rp(4) },
  methodChipText: { fontSize: rf(11), color: T.textSecondary },

  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: rp(10) },
  statCard: {
    width: '31%', backgroundColor: T.surface, borderRadius: RADIUS.md, borderWidth: 1, borderColor: T.border,
    padding: rp(12), gap: rp(2),
  },
  statValue: { fontSize: FONT.lg, fontWeight: '800', color: T.text },
  statLabel: { fontSize: rf(10), color: T.textSecondary },
  statSub: { fontSize: rf(9), color: T.textMuted },

  navCard: {
    flexDirection: 'row', alignItems: 'center', gap: rp(12),
    backgroundColor: T.surface, borderRadius: RADIUS.md, borderWidth: 1, borderColor: T.border, padding: SPACING.md,
  },
  navCardTitle: { fontSize: FONT.sm, fontWeight: '700', color: T.text },
  navCardDesc: { fontSize: rf(11), color: T.textSecondary, marginTop: rp(2) },

  testCard: { backgroundColor: T.surface, borderRadius: RADIUS.md, borderWidth: 1, borderColor: T.border, padding: SPACING.md, gap: rp(8) },
  testHead: { flexDirection: 'row', alignItems: 'center', gap: rp(6) },
  testSeg: { paddingHorizontal: rp(10), paddingVertical: rp(4), borderRadius: RADIUS.full, backgroundColor: T.surfaceAlt },
  testSegOn: { backgroundColor: T.primary },
  testSegText: { fontSize: rf(11), fontWeight: '700', color: T.textSecondary },
  testSegTextOn: { color: '#fff' },
  testRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: rp(4), borderBottomWidth: 1, borderBottomColor: T.border },
  testCell: { flex: 1, fontSize: rf(12), color: T.text, textAlign: 'right' },
  testCol: { flex: 1, fontSize: rf(10), color: T.textSecondary, textAlign: 'right', textTransform: 'uppercase', letterSpacing: 1 },
  testLabel: { flex: 2, textAlign: 'left', color: T.textSecondary },
});
