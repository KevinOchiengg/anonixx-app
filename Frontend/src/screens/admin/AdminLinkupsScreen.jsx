/** Who knocked on whom, what they paid, and whether anyone talked (super admin). Web twin: Web/app/admin/linkups/page.tsx. */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, ScrollView, Text, TextInput, TouchableOpacity, View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowRight, Search } from 'lucide-react-native';

import { rs, rp, rf, SPACING, FONT, RADIUS } from '../../utils/responsive';
import { openActivity } from '../../utils/activity';
import T from '../../utils/theme';
import { apiFetch, AdminHeader, AdminPager, AllClear, a } from './adminShared';

const LIMIT = 50;
const STATUSES = [['', 'All'], ['accepted', 'In the chat'], ['pending', 'Waiting'], ['declined', 'Declined'], ['refunded', 'Refunded']];
const RANGES = [7, 30, 90, 365];

const Chip = ({ on, label, onPress }) => (
  <TouchableOpacity style={[s.chip, on && s.chipOn]} onPress={onPress} activeOpacity={0.85}>
    <Text style={[s.chipText, on && { color: '#fff' }]}>{label}</Text>
  </TouchableOpacity>
);

const Who = ({ p, onPress }) => {
  const label = p.name || p.username || 'Unknown';
  return (
    <TouchableOpacity style={s.who} onPress={onPress} activeOpacity={0.7}>
      {p.avatar_url
        ? <Image source={{ uri: p.avatar_url }} style={s.av} />
        : <View style={[s.av, s.avEmpty]}><Text style={s.avText}>{label.slice(0, 1).toUpperCase()}</Text></View>}
      <Text style={[s.name, p.banned && { color: '#ff6b61' }]} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );
};

const Row = React.memo(({ r, open, onToggle, go }) => (
  <TouchableOpacity style={[a.card, s.card]} onPress={() => onToggle(r.id)} activeOpacity={0.9}>
    <View style={s.people}>
      <Who p={r.sender} onPress={() => go(`/room/${r.sender.id}`)} />
      <ArrowRight size={rs(14)} color={T.textMuted} />
      <Who p={r.poster} onPress={() => go(`/room/${r.poster.id}`)} />
    </View>
    {r.snippet ? <Text style={a.cardBody} numberOfLines={open ? undefined : 1}>{r.snippet}</Text> : null}
    {r.pitch ? <Text style={[a.cardBody, s.pitch]} numberOfLines={open ? undefined : 1}>“{r.pitch}”</Text> : null}
    <View style={s.meta}>
      <View style={[s.tag, r.status === 'accepted' && s.tagOk, r.status === 'declined' && s.tagNo]}>
        <Text style={[s.tagText, r.status === 'accepted' && { color: '#34c759' }, r.status === 'declined' && { color: '#ff6b61' }]}>
          {r.status === 'accepted' ? 'in the chat' : r.status}
        </Text>
      </View>
      <Text style={a.cardMeta} numberOfLines={1}>
        {r.paid ? `${r.cost} coins` : 'Free'}{r.refunded ? ' · refunded' : ''}
        {r.connection_id ? ` · ${r.poster_replied ? 'replied' : 'no reply'}` : ''}
        {r.created_at ? ` · ${new Date(r.created_at).toLocaleDateString()}` : ''}
      </Text>
    </View>
    {open && r.drop_id ? (
      <TouchableOpacity onPress={() => go(`/drop/${r.drop_id}`)}><Text style={s.link}>Open the drop</Text></TouchableOpacity>
    ) : null}
  </TouchableOpacity>
));

export default function AdminLinkupsScreen({ navigation }) {
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [status, setStatus] = useState('');
  const [days, setDays] = useState(30);
  const [skip, setSkip] = useState(0);
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState(null);
  const list = useRef(null);

  useEffect(() => { const t = setTimeout(() => { setSkip(0); setTerm(q.trim()); }, 350); return () => clearTimeout(t); }, [q]);
  useEffect(() => {
    const p = new URLSearchParams({ skip: String(skip), limit: String(LIMIT), days: String(days) });
    if (status) p.set('status', status);
    if (term) p.set('q', term);
    setErr('');
    apiFetch(`/admin/linkups?${p}`)
      .then(({ ok, status: code, data }) => {
        if (ok) { setD(data); list.current?.scrollToOffset({ offset: 0, animated: false }); }
        else setErr(code === 403 ? 'Link ups are visible to the super admin.' : data?.detail || 'Could not load link ups.');
      })
      .catch(() => setErr('Could not load link ups.'));
  }, [skip, days, status, term]);

  const go = useCallback((url) => openActivity(navigation, url), [navigation]);
  const toggle = useCallback((id) => setOpen((o) => (o === id ? null : id)), []);
  const pick = (fn) => (v) => { setSkip(0); fn(v); };

  const header = (
    <View style={{ gap: rp(10) }}>
      {d ? (
        <View style={s.stats}>
          {[['Link ups', d.total], ['Senders', d.summary.unique_senders], ['Coins kept', d.summary.coins_kept]].map(([l, v]) => (
            <View key={l} style={s.stat}><Text style={s.statVal}>{Number(v).toLocaleString()}</Text><Text style={a.cardMeta}>{l}</Text></View>
          ))}
        </View>
      ) : null}
      {err ? <Text style={[a.emptyText, { marginTop: 0 }]}>{err}</Text> : null}
    </View>
  );

  return (
    <SafeAreaView style={a.safe} edges={['top', 'left', 'right']}>
      <AdminHeader title="Link ups" sub="Who knocked on whom, what they paid, and whether anyone talked." onBack={() => navigation.goBack()} />
      <View style={a.searchRow}>
        <Search size={rs(16)} color={T.textMuted} />
        <TextInput style={a.searchInput} value={q} onChangeText={setQ} placeholder="Name, @username or email"
          placeholderTextColor={T.textMuted} autoCapitalize="none" autoCorrect={false} returnKeyType="search" />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips} style={{ flexGrow: 0 }}>
        {STATUSES.map(([k, l]) => <Chip key={k || 'all'} on={status === k} label={l} onPress={() => pick(setStatus)(k)} />)}
        <View style={s.sep} />
        {RANGES.map((r) => <Chip key={r} on={days === r} label={`${r}d`} onPress={() => pick(setDays)(r)} />)}
      </ScrollView>
      {!d && !err ? (
        <View style={a.centered}><ActivityIndicator color={T.primary} size="large" /></View>
      ) : (
        <FlatList
          ref={list}
          data={d?.linkups || []}
          keyExtractor={(r) => r.id}
          renderItem={({ item }) => <Row r={item} open={open === item.id} onToggle={toggle} go={go} />}
          ListHeaderComponent={header}
          ListEmptyComponent={d ? <AllClear text="No link ups in this range." /> : null}
          ListFooterComponent={d ? <AdminPager skip={d.skip} limit={d.limit} total={d.total} onSkip={setSkip} /> : null}
          contentContainerStyle={a.listContent}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={12}
          windowSize={7}
        />
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  chips: { paddingHorizontal: SPACING.md, paddingVertical: rp(10), gap: rp(6), alignItems: 'center' },
  chip: { paddingHorizontal: rp(12), height: rs(30), borderRadius: RADIUS.full, borderWidth: 1, borderColor: T.border, justifyContent: 'center' },
  chipOn: { backgroundColor: T.primary, borderColor: T.primary },
  chipText: { fontSize: FONT.xs, fontWeight: '700', color: T.textSecondary },
  sep: { width: 1, height: rs(18), backgroundColor: T.border, marginHorizontal: rp(4) },
  stats: { flexDirection: 'row', gap: rp(8) },
  stat: { flex: 1, backgroundColor: T.surface, borderRadius: RADIUS.md, borderWidth: 1, borderColor: T.border, padding: rp(10), gap: rp(2) },
  statVal: { fontSize: FONT.md, fontWeight: '800', color: T.text },
  card: { gap: rp(4), paddingVertical: rp(10) },
  people: { flexDirection: 'row', alignItems: 'center', gap: rp(6) },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: rp(6), minWidth: 0 },
  av: { width: rs(24), height: rs(24), borderRadius: rs(12) },
  avEmpty: { backgroundColor: 'rgba(255,99,74,0.16)', alignItems: 'center', justifyContent: 'center' },
  avText: { color: T.primary, fontSize: rf(11), fontWeight: '700' },
  name: { flexShrink: 1, fontSize: FONT.sm, fontWeight: '700', color: T.text },
  pitch: { fontStyle: 'italic', opacity: 0.75 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: rp(6) },
  tag: { borderRadius: RADIUS.full, paddingHorizontal: rp(8), paddingVertical: rp(1), backgroundColor: T.surfaceAlt },
  tagOk: { backgroundColor: 'rgba(52,199,89,0.16)' },
  tagNo: { backgroundColor: 'rgba(255,59,48,0.14)' },
  tagText: { fontSize: rf(10), fontWeight: '700', color: T.textSecondary },
  link: { color: T.primary, fontSize: FONT.xs, fontWeight: '700', marginTop: rp(2) },
});
