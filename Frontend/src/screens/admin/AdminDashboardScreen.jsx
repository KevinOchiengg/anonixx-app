/** Admin overview: counts, revenue (refreshed often), links to users and moderation. */
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ArrowLeft, BadgeCheck, Users, Flag, TrendingUp, Megaphone, AlertTriangle, FileText, MessageCircle, RotateCcw, Search, HeartHandshake, Sparkles, Activity } from 'lucide-react-native';

import { rs, rf, rp, SPACING, FONT, RADIUS, HIT_SLOP } from '../../utils/responsive';
import { useToast } from '../../components/ui/Toast';
import { API_BASE_URL } from '../../config/api';
import T from '../../utils/theme';

const REVENUE_POLL_MS = 5000;

const StatCard = React.memo(({ label, value, sub }) => (
  <View style={s.statCard}>
    <Text style={s.statValue}>{value}</Text>
    <Text style={s.statLabel}>{label}</Text>
    {sub ? <Text style={s.statSub}>{sub}</Text> : null}
  </View>
));

export default function AdminDashboardScreen({ navigation }) {
  const { showToast } = useToast();
  const [stats, setStats]     = useState(null);
  const [revenue, setRevenue] = useState(null);
  const [role, setRole]       = useState({ is_super_admin: false });
  const [loading, setLoading] = useState(true);
  const pollRef = useRef(null);

  const authHeaders = useCallback(async () => {
    const token = await AsyncStorage.getItem('token');
    return { Authorization: `Bearer ${token}` };
  }, []);

  const loadStats = useCallback(async (silent = false) => {
    try {
      const headers = await authHeaders();
      const [statsRes, revRes, meRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/v1/admin/stats`, { headers }),
        fetch(`${API_BASE_URL}/api/v1/admin/revenue`, { headers }),
        fetch(`${API_BASE_URL}/api/v1/admin/me`, { headers }),
      ]);
      if (statsRes.status === 403) {
        showToast({ type: 'error', message: 'Admin access required.' });
        navigation.goBack();
        return;
      }
      if (statsRes.ok) setStats(await statsRes.json());
      if (revRes.ok) setRevenue(await revRes.json());
      if (meRes.ok) setRole(await meRes.json());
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

  return (
    <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={HIT_SLOP} style={s.headerBtn}>
          <ArrowLeft size={rs(20)} color={T.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>{role.is_super_admin ? 'Super admin' : 'Admin'}</Text>
        <View style={s.headerBtn} />
      </View>

      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        {/* Revenue ticker */}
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

        {/* Stat grid */}
        <View style={s.statGrid}>
          <StatCard label="Total users" value={stats?.users?.total ?? 0} sub={`${stats?.users?.active_last_30d ?? 0} active (30d)`} />
          <StatCard label="Admins" value={stats?.users?.admins ?? 0} />
          <StatCard label="Banned" value={stats?.users?.banned ?? 0} />
          <StatCard label="Verified" value={stats?.users?.verified ?? 0} />
          <StatCard label="Total drops" value={stats?.content?.total_drops ?? 0} sub={`${stats?.content?.drops_today ?? 0} today`} />
          <StatCard label="Open chats" value={stats?.support?.open_conversations ?? 0} />
          <StatCard label="Refunds" value={stats?.support?.pending_refunds ?? 0} sub="pending" />
        </View>

        {/* Nav */}
        <TouchableOpacity style={s.navCard} onPress={() => navigation.navigate('AdminUsers', { isSuper: !!role.is_super_admin })} activeOpacity={0.85}>
          <Users size={rs(20)} color={T.primary} />
          <View style={{ flex: 1 }}>
            <Text style={s.navCardTitle}>Users</Text>
            <Text style={s.navCardDesc}>
              {role.is_super_admin ? 'Search, ban, delete, verify, grant admin, adjust coins' : 'Search, ban, verify'}
            </Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity style={s.navCard} onPress={() => navigation.navigate('AdminPosts')} activeOpacity={0.85}>
          <FileText size={rs(20)} color={T.primary} />
          <View style={{ flex: 1 }}>
            <Text style={s.navCardTitle}>Posts</Text>
            <Text style={s.navCardDesc}>Browse, search and delete any post</Text>
          </View>
        </TouchableOpacity>

        {role.is_super_admin ? (
          <TouchableOpacity style={s.navCard} onPress={() => navigation.navigate('AdminLinkups')} activeOpacity={0.85}>
            <HeartHandshake size={rs(20)} color={T.primary} />
            <View style={{ flex: 1 }}>
              <Text style={s.navCardTitle}>Link ups</Text>
              <Text style={s.navCardDesc}>Who knocked on whom, what they paid, and whether anyone talked</Text>
            </View>
          </TouchableOpacity>
        ) : null}

        <TouchableOpacity style={s.navCard} onPress={() => navigation.navigate('AdminSupport')} activeOpacity={0.85}>
          <MessageCircle size={rs(20)} color={T.primary} />
          <View style={{ flex: 1 }}>
            <Text style={s.navCardTitle}>Customer support</Text>
            <Text style={s.navCardDesc}>Chat with users who wrote in</Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          style={s.navCard}
          onPress={() => navigation.navigate('AdminRefunds', { isSuper: !!role.is_super_admin })}
          activeOpacity={0.85}
        >
          <RotateCcw size={rs(20)} color={T.primary} />
          <View style={{ flex: 1 }}>
            <Text style={s.navCardTitle}>Refund requests</Text>
            <Text style={s.navCardDesc}>{role.is_super_admin ? 'Accept or reject coin refunds' : 'View — a super admin decides'}</Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity style={s.navCard} onPress={() => navigation.navigate('AdminModeration')} activeOpacity={0.85}>
          <Flag size={rs(20)} color={T.primary} />
          <View style={{ flex: 1 }}>
            <Text style={s.navCardTitle}>Moderation queue</Text>
            <Text style={s.navCardDesc}>Flagged and hidden drops awaiting review</Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity style={s.navCard} onPress={() => navigation.navigate('AdminSearch')} activeOpacity={0.85}>
          <Search size={rs(20)} color={T.primary} />
          <View style={{ flex: 1 }}>
            <Text style={s.navCardTitle}>Search</Text>
            <Text style={s.navCardDesc}>What people search, can't find, and the slang list</Text>
          </View>
        </TouchableOpacity>

        {role.is_super_admin ? (
          <TouchableOpacity style={s.navCard} onPress={() => navigation.navigate('AdminAds')} activeOpacity={0.85}>
            <Megaphone size={rs(20)} color={T.primary} />
            <View style={{ flex: 1 }}>
              <Text style={s.navCardTitle}>Feed ads</Text>
              <Text style={s.navCardDesc}>Offers, earnings and feed ads</Text>
            </View>
          </TouchableOpacity>
        ) : null}

        {role.is_super_admin ? (
          <TouchableOpacity style={s.navCard} onPress={() => navigation.navigate('AdminAdvertisers')} activeOpacity={0.85}>
            <BadgeCheck size={rs(20)} color={T.primary} />
            <View style={{ flex: 1 }}>
              <Text style={s.navCardTitle}>Advertisers</Text>
              <Text style={s.navCardDesc}>Verify advertisers, review paid ads, payments and refunds</Text>
            </View>
          </TouchableOpacity>
        ) : null}

        {role.is_super_admin ? (
          <TouchableOpacity style={s.navCard} onPress={() => navigation.navigate('AdminLive')} activeOpacity={0.85}>
            <Activity size={rs(20)} color={T.primary} />
            <View style={{ flex: 1 }}>
              <Text style={s.navCardTitle}>Live now</Text>
              <Text style={s.navCardDesc}>Who's in the app and on the website right now</Text>
            </View>
          </TouchableOpacity>
        ) : null}

        {role.is_super_admin ? (
          <TouchableOpacity style={s.navCard} onPress={() => navigation.navigate('AdminCaptionAi')} activeOpacity={0.85}>
            <Sparkles size={rs(20)} color={T.primary} />
            <View style={{ flex: 1 }}>
              <Text style={s.navCardTitle}>AI captions</Text>
              <Text style={s.navCardDesc}>Caption tone and offers, and which captions perform</Text>
            </View>
          </TouchableOpacity>
        ) : null}

        <TouchableOpacity style={s.navCard} onPress={() => navigation.navigate('AdminDeceptionReports')} activeOpacity={0.85}>
          <AlertTriangle size={rs(20)} color={T.primary} />
          <View style={{ flex: 1 }}>
            <Text style={s.navCardTitle}>Deception reports</Text>
            <Text style={s.navCardDesc}>Fake confession claims — refund + strike on confirm</Text>
          </View>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  centered: { justifyContent: 'center', alignItems: 'center' },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: SPACING.md, paddingVertical: rp(12),
    borderBottomWidth: 1, borderBottomColor: T.border,
  },
  headerBtn: { padding: rp(4), width: rs(28) },
  headerTitle: { fontSize: FONT.md, fontWeight: '700', color: T.text, fontFamily: 'PlayfairDisplay-Bold' },
  content: { padding: SPACING.md, gap: SPACING.md, paddingBottom: rs(60) },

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
});
