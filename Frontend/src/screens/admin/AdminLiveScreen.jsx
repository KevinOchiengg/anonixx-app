/** Who's online right now (super admin): app users and website visitors. Refreshes every 15s.
 * Web twin: LivePanel in Web/components/admin/visitors/Live.tsx (Visitors · Live). */
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { rf, rp, rs } from '../../utils/responsive';
import T from '../../utils/theme';
import { apiFetch, AdminHeader, a } from './adminShared';

const EVERY = 15000;

const onFor = (iso) => {
  if (!iso) return '—';
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${m % 60}m`;
};

const ago = (iso) => {
  if (!iso) return '—';
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  return d < 1 ? 'today' : d < 30 ? `${d}d ago` : d < 365 ? `${Math.floor(d / 30)}mo ago` : `${Math.floor(d / 365)}y ago`;
};

const Tag = ({ label, tone }) => (
  <View style={[a.badge, tone === 'ok' && s.tagOk, tone === 'warn' && s.tagWarn]}>
    <Text style={[a.badgeText, tone === 'ok' && { color: '#10b981' }, tone === 'warn' && { color: '#f59e0b' }]}>{label}</Text>
  </View>
);

function Pager({ page, total, size, onPage }) {
  const pages = Math.ceil(total / size);
  if (pages <= 1) return null;
  return (
    <View style={a.pager}>
      <TouchableOpacity style={[a.pagerBtn, page === 0 && { opacity: 0.35 }]} disabled={page === 0} onPress={() => onPage(page - 1)}>
        <Text style={a.btnText}>Prev</Text>
      </TouchableOpacity>
      <Text style={a.cardMeta}>{page * size + 1}–{Math.min(total, (page + 1) * size)} of {total.toLocaleString()}</Text>
      <TouchableOpacity style={[a.pagerBtn, page >= pages - 1 && { opacity: 0.35 }]} disabled={page >= pages - 1} onPress={() => onPage(page + 1)}>
        <Text style={a.btnText}>Next</Text>
      </TouchableOpacity>
    </View>
  );
}

export default function AdminLiveScreen({ navigation }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [appPage, setAppPage] = useState(0);
  const [webPage, setWebPage] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const r = await apiFetch(`/admin/live?app_page=${appPage}&web_page=${webPage}`).catch(() => null);
    if (!r?.ok) { setError(r?.status === 403 ? 'Only the super admin can see this.' : "Couldn't load. Pull to try again."); return; }
    const x = r.data || {};
    const app = x.app || [], web = x.web || [];
    setD({ minutes: x.minutes ?? 5, size: x.page_size || 20, app, web, appTotal: x.app_total ?? app.length, webTotal: x.web_total ?? web.length });
    setError('');
  }, [appPage, webPage]);

  useFocusEffect(useCallback(() => {
    load();
    const t = setInterval(() => { if (AppState.currentState === 'active') load(); }, EVERY);
    return () => clearInterval(t);
  }, [load]));

  // People leave between refreshes: if this page emptied, step back to the last one.
  useEffect(() => {
    if (!d) return;
    const last = (total) => Math.max(0, Math.ceil(total / d.size) - 1);
    if (appPage > last(d.appTotal)) setAppPage(last(d.appTotal));
    if (webPage > last(d.webTotal)) setWebPage(last(d.webTotal));
  }, [d, appPage, webPage]);

  const refresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  return (
    <SafeAreaView style={a.safe} edges={['top']}>
      <AdminHeader title="Live now" sub="Who is in the app and on the website right now." onBack={() => navigation.goBack()} />
      {!d && !error ? <View style={a.centered}><ActivityIndicator color={T.primary} /></View> : (
        <ScrollView contentContainerStyle={a.listContent} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={T.primary} />}>
          {error ? <Text style={s.err}>{error}</Text> : null}
          {d ? (
            <>
              <View style={[a.card, s.hero]}>
                <View style={s.heroRow}>
                  <View style={[s.dot, !(d.appTotal + d.webTotal) && s.dotOff]} />
                  <Text style={s.big}>{(d.appTotal + d.webTotal).toLocaleString()}</Text>
                </View>
                <Text style={a.cardMeta}>
                  {d.appTotal.toLocaleString()} in the app · {d.webTotal.toLocaleString()} on the website in the last {d.minutes} minutes. Refreshes every 15s.
                </Text>
              </View>

              <Text style={s.h}>In the app</Text>
              {d.app.length ? d.app.map((u) => (
                <View key={u.user_id} style={a.card}>
                  <Text style={a.cardTitle}>{u.name || u.user_id.slice(-6)}{u.gender ? <Text style={a.cardMeta}>  · {u.gender}</Text> : null}</Text>
                  <View style={s.tags}>
                    {u.is_new ? <Tag label="new this week" tone="ok" /> : null}
                    {u.premium ? <Tag label="premium" /> : null}
                    {u.admin ? <Tag label="admin" tone="warn" /> : null}
                    {u.purchases ? <Tag label={`paid ×${u.purchases}`} tone="ok" /> : null}
                  </View>
                  <Text style={a.cardMeta}>
                    {u.country || 'Unknown'} · on for {onFor(u.since)} · {u.drops_seen} drops seen · joined {ago(u.joined)} · {u.coins} coins
                  </Text>
                </View>
              )) : <Text style={s.empty}>Nobody in the app right now.</Text>}
              <Pager page={appPage} total={d.appTotal} size={d.size} onPage={setAppPage} />

              <Text style={s.h}>On the website</Text>
              <Text style={a.cardMeta}>Anonymous: a browser, never linked to an account.</Text>
              {d.web.length ? d.web.map((w) => (
                <View key={w.vid} style={a.card}>
                  <Text style={a.cardTitle}>#{w.vid.slice(0, 6)}</Text>
                  <View style={s.tags}>
                    <Tag label={w.signed_up ? 'signed up' : w.signed_in ? 'member' : 'guest'} tone={w.signed_up ? 'ok' : undefined} />
                    <Tag label={w.returning ? 'returning' : 'first visit'} tone={w.returning ? undefined : 'ok'} />
                  </View>
                  <Text style={a.cardMeta}>
                    {w.country || 'Unknown'} · {w.device || '—'} · {w.browser || '—'} · on for {onFor(w.since)} · {w.pages} page{w.pages === 1 ? '' : 's'} · from {w.came_from || 'direct'}
                  </Text>
                  <Text style={a.cardBody} numberOfLines={1}>Now on {w.path}</Text>
                  {w.drops?.length ? <Text style={a.cardMeta} numberOfLines={2}>Opened: {w.drops[0].teaser}{w.drops.length > 1 ? ` +${w.drops.length - 1} more` : ''}</Text> : null}
                  {w.searches?.length ? <Text style={a.cardMeta} numberOfLines={1}>Searched: {w.searches.join(', ')}</Text> : null}
                </View>
              )) : <Text style={s.empty}>Nobody on the website right now.</Text>}
              <Pager page={webPage} total={d.webTotal} size={d.size} onPage={setWebPage} />
            </>
          ) : null}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  hero: { alignItems: 'flex-start' },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: rp(10) },
  dot: { width: rs(10), height: rs(10), borderRadius: rs(5), backgroundColor: '#34d399' },
  dotOff: { backgroundColor: T.textMuted },
  big: { fontSize: rf(32), fontWeight: '800', color: T.text },
  h: { fontSize: rf(15), fontWeight: '700', color: T.text, marginTop: rp(10) },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: rp(6) },
  tagOk: { backgroundColor: 'rgba(16,185,129,0.14)' },
  tagWarn: { backgroundColor: 'rgba(245,158,11,0.14)' },
  empty: { color: T.textMuted, fontSize: rf(13), paddingVertical: rp(6) },
  err: { color: '#ef4444', fontSize: rf(13) },
});
