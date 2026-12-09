/** AI captions (super admin): engine settings, and how AI-captioned official drops perform.
 * Web twin: Web/components/admin/CaptionAi.tsx (Captions page tabs). */
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { rf, rp, rs, RADIUS } from '../../utils/responsive';
import T from '../../utils/theme';
import { TONES, words } from '../../utils/captionAi';
import { apiFetch, AdminHeader, a } from './adminShared';

const GROUP_LABEL = { style: 'By caption style', emotion: 'By emotion', hook: 'By hook', cta: 'By call to action' };
const pct = (n) => (n == null ? '—' : `${n}%`);

const Chip = ({ label, on, onPress }) => (
  <TouchableOpacity style={[s.chip, on && s.chipOn]} onPress={onPress}>
    <Text style={[s.chipText, on && s.chipTextOn]}>{label}</Text>
  </TouchableOpacity>
);

const Stepper = ({ label, value, min, max, step = 1, onChange }) => (
  <View style={s.stepRow}>
    <Text style={s.meta}>{label}</Text>
    <View style={s.stepper}>
      <TouchableOpacity style={s.stepBtn} onPress={() => onChange(Math.max(min, value - step))}><Text style={s.stepText}>−</Text></TouchableOpacity>
      <Text style={s.stepValue}>{value}</Text>
      <TouchableOpacity style={s.stepBtn} onPress={() => onChange(Math.min(max, value + step))}><Text style={s.stepText}>+</Text></TouchableOpacity>
    </View>
  </View>
);

function Settings() {
  const [meta, setMeta] = useState(null);
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    apiFetch('/caption-ai/settings').then(({ ok, data }) => {
      if (ok) { setMeta(data); setSt(data.settings); } else setNote(data?.detail || 'Could not load.');
    });
  }, []);

  if (!st) return note ? <Text style={s.err}>{note}</Text> : <ActivityIndicator color={T.primary} style={{ marginTop: rs(20) }} />;
  const put = (k, v) => setSt((x) => ({ ...x, [k]: v }));
  const flip = (list, v, max = 99) => (list.includes(v) ? list.filter((x) => x !== v) : list.length < max ? [...list, v] : list);
  const save = async () => {
    setBusy(true);
    const { ok, data } = await apiFetch('/caption-ai/settings', { method: 'PUT', body: st });
    setBusy(false);
    if (ok) { setSt(data.settings); setNote('Saved.'); } else setNote(typeof data?.detail === 'string' ? data.detail : 'That did not save.');
  };

  return (
    <View style={s.card}>
      <Text style={s.meta}>In the Post Studio, video posts get a "Write captions" button. The AI watches the clip and drafts options; nothing posts without you. Explicit videos get a caption from the bank instead.</Text>
      <View style={s.switchRow}>
        <Text style={s.name}>AI captions on</Text>
        <Switch value={st.enabled} onValueChange={(v) => put('enabled', v)} trackColor={{ true: T.primary, false: T.surfaceAlt }} thumbColor="#fff" />
      </View>
      <Text style={s.name}>Default tone (up to 3)</Text>
      <View style={s.chips}>{TONES.map((t) => <Chip key={t} label={t} on={st.tones.includes(t)} onPress={() => put('tones', flip(st.tones, t, 3))} />)}</View>
      <Text style={s.name}>Main objective</Text>
      <View style={s.chips}>{['auto', ...meta.objectives].map((o) => <Chip key={o} label={o} on={st.objective === o} onPress={() => put('objective', o)} />)}</View>
      <Text style={s.name}>Emoji</Text>
      <View style={s.chips}>{['none', 'light', 'lots'].map((o) => <Chip key={o} label={o} on={st.emoji === o} onPress={() => put('emoji', o)} />)}</View>
      <Stepper label="Options per video" value={st.options} min={3} max={5} onChange={(v) => put('options', v)} />
      <Stepper label="Longest caption" value={st.max_length} min={60} max={500} step={20} onChange={(v) => put('max_length', v)} />
      <Stepper label="Frames looked at" value={st.frames} min={4} max={12} onChange={(v) => put('frames', v)} />
      <View style={s.switchRow}>
        <Text style={[s.name, { flex: 1 }]}>Match affiliate offers (active, non-adult offers)</Text>
        <Switch value={st.affiliate} onValueChange={(v) => put('affiliate', v)} trackColor={{ true: T.primary, false: T.surfaceAlt }} thumbColor="#fff" />
      </View>
      {st.affiliate ? (
        <>
          <Text style={s.name}>Offer categories it may match (none = all)</Text>
          <View style={s.chips}>{meta.categories.map((c) => <Chip key={c.id} label={c.label} on={st.categories.includes(c.id)} onPress={() => put('categories', flip(st.categories, c.id))} />)}</View>
        </>
      ) : null}
      <TouchableOpacity style={[a.btn, a.btnPrimary, busy && { opacity: 0.5 }]} disabled={busy} onPress={save}>
        <Text style={[a.btnText, { color: '#fff' }]}>{busy ? 'Saving…' : 'Save'}</Text>
      </TouchableOpacity>
      {note ? <Text style={s.meta}>{note}</Text> : null}
    </View>
  );
}

function Report() {
  const [days, setDays] = useState(30);
  const [r, setR] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setR(null);
    const { ok, data } = await apiFetch(`/caption-ai/report?days=${days}`);
    if (ok) setR(data); else setError(data?.detail || 'Could not load.');
  }, [days]);
  useEffect(() => { load(); }, [load]);

  if (error) return <Text style={s.err}>{error}</Text>;
  return (
    <>
      <View style={s.chips}>{[7, 30, 90].map((d) => <Chip key={d} label={`${d} days`} on={days === d} onPress={() => setDays(d)} />)}</View>
      {!r ? <ActivityIndicator color={T.primary} style={{ marginTop: rs(20) }} /> : (
        <>
          <Text style={s.meta}>{r.spend.analyses} videos read for about ${r.spend.usd.toFixed(2)}. A leader shows only once two or more groups each have 5+ posts and 500+ views. {r.note}</Text>
          {Object.entries(r.groups).map(([name, g]) => (
            <View key={name} style={s.card}>
              <Text style={s.name}>{GROUP_LABEL[name]}{g.leader ? `  ·  best: ${words(g.leader)}` : ''}</Text>
              {g.rows.length ? g.rows.map((row) => (
                <View key={row.key} style={s.row}>
                  <Text style={s.rowKey}>{words(row.key)}{row.enough_data ? '' : ' (too early)'}</Text>
                  <Text style={s.meta}>
                    {row.posts} posts · {row.views.toLocaleString()} views · {pct(row.engagement_rate)} engagement · {pct(row.completion_rate)} watched to end · {row.offer_taps} offer taps ({pct(row.offer_ctr)})
                  </Text>
                </View>
              )) : <Text style={s.meta}>No AI-captioned posts yet.</Text>}
            </View>
          ))}
          <View style={s.card}>
            <Text style={s.name}>Openings used 3+ times</Text>
            {r.repeated_openings.length ? r.repeated_openings.map((o) => <Text key={o.opening} style={s.meta}>“{o.opening}…” × {o.count}</Text>)
              : <Text style={s.meta}>Nothing repeating.</Text>}
          </View>
        </>
      )}
    </>
  );
}

export default function AdminCaptionAiScreen({ navigation }) {
  const [tab, setTab] = useState('settings');
  return (
    <SafeAreaView style={a.safe} edges={['top']}>
      <AdminHeader title="AI captions" onBack={() => navigation.goBack()} />
      <View style={[s.chips, { paddingHorizontal: rp(14), paddingVertical: rp(10) }]}>
        <Chip label="Settings" on={tab === 'settings'} onPress={() => setTab('settings')} />
        <Chip label="Performance" on={tab === 'report'} onPress={() => setTab('report')} />
      </View>
      <ScrollView contentContainerStyle={[a.listContent, { gap: rp(10) }]}>
        {tab === 'settings' ? <Settings /> : <Report />}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  card: { padding: rp(14), borderRadius: RADIUS.lg, backgroundColor: T.surface, borderWidth: 1, borderColor: T.border, gap: rp(8) },
  name: { color: T.text, fontSize: rf(14), fontWeight: '800' },
  meta: { color: T.textSecondary, fontSize: rf(12.5), lineHeight: rf(18) },
  err: { color: T.danger, margin: rp(16) },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: rp(6) },
  chip: { paddingHorizontal: rp(12), paddingVertical: rp(7), borderRadius: RADIUS.full, borderWidth: 1, borderColor: T.border },
  chipOn: { borderColor: T.primary, backgroundColor: 'rgba(255,99,74,0.12)' },
  chipText: { color: T.textSecondary, fontSize: rf(12.5), fontWeight: '700' },
  chipTextOn: { color: T.primary },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: rp(10) },
  stepRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: rp(8) },
  stepBtn: { width: rs(32), height: rs(32), borderRadius: rs(16), alignItems: 'center', justifyContent: 'center', backgroundColor: T.surfaceAlt, borderWidth: 1, borderColor: T.border },
  stepText: { color: T.text, fontSize: rf(16), fontWeight: '800' },
  stepValue: { color: T.text, fontSize: rf(14), fontWeight: '800', minWidth: rs(36), textAlign: 'center' },
  row: { gap: 2, paddingTop: rp(6), borderTopWidth: 1, borderTopColor: T.border },
  rowKey: { color: T.text, fontSize: rf(13), fontWeight: '700', textTransform: 'capitalize' },
});
