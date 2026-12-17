/** AI captions (super admin): the switch and settings, progress, recent results with restore, and performance.
 * Web twin: Web/components/admin/CaptionAi.tsx (Captions page tabs). */
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { rf, rp, rs, RADIUS } from '../../utils/responsive';
import T from '../../utils/theme';
import { confirm } from '../../utils/confirm';
import { STATUS_LABEL, words } from '../../utils/captionAi';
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
  const [cfg, setCfg] = useState(null);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    const [m, status] = await Promise.all([apiFetch('/caption-ai/settings'), apiFetch('/caption-ai/status')]);
    if (m.ok && status.ok) { setMeta(m.data); setCfg(m.data.settings); setSt(status.data); } else setNote(m.data?.detail || status.data?.detail || 'Could not load.');
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!cfg || !st) return note ? <Text style={s.err}>{note}</Text> : <ActivityIndicator color={T.primary} style={{ marginTop: rs(20) }} />;
  const put = (k, v) => setCfg((x) => ({ ...x, [k]: v }));
  const flip = (list, v) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const save = async (patch) => {
    setBusy('save');
    const { ok, data } = await apiFetch('/caption-ai/settings', { method: 'PUT', body: patch });
    if (ok) { setCfg(data.settings); setNote('Saved.'); const r = await apiFetch('/caption-ai/status'); if (r.ok) setSt(r.data); } else setNote(typeof data?.detail === 'string' ? data.detail : 'That did not save.');
    setBusy('');
  };
  const toggle = async () => {
    if (!cfg.auto && !(await confirm({
      title: 'Turn on AI captions?',
      message: `The AI writes the caption on every official photo and video drop, replacing the current one (each original is kept and can be restored). ${st.waiting} drops are waiting; it does up to ${cfg.daily_limit} a day.`,
      confirmLabel: 'Turn on',
    }))) return;
    save({ auto: !cfg.auto });
  };
  const act = async (id, path) => {
    setBusy(id);
    const { ok, data } = await apiFetch(path, { method: 'POST' });
    if (!ok) setNote(data?.detail || 'That did not work.');
    const r = await apiFetch('/caption-ai/status');
    if (r.ok) setSt(r.data);
    setBusy('');
  };

  return (
    <>
      <View style={s.card}>
        <View style={s.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={s.name}>AI captions</Text>
            <Text style={s.meta}>After you post, the AI reads each official photo and video drop, picks the tone and writes its caption.</Text>
          </View>
          <Switch value={cfg.auto} onValueChange={toggle} disabled={!!busy || !meta.ready} trackColor={{ true: T.primary, false: T.surfaceAlt }} thumbColor="#fff" />
        </View>
        {!meta.ready ? <Text style={s.err}>ANTHROPIC_API_KEY isn't set on the server, so it can't run.</Text> : null}
        <Text style={s.meta}>
          {st.waiting} waiting · {st.counts.captioned || 0} captioned · {st.today}/{st.daily_limit} today
          {st.counts.needs_review ? ` · ${st.counts.needs_review} to check` : ''}{st.counts.explicit ? ` · ${st.counts.explicit} explicit, kept` : ''}
          {st.counts.failed ? ` · ${st.counts.failed} couldn't read` : ''}
        </Text>
      </View>

      <View style={s.card}>
        <Text style={s.name}>Emoji</Text>
        <View style={s.chips}>{['none', 'light', 'lots'].map((o) => <Chip key={o} label={o} on={cfg.emoji === o} onPress={() => put('emoji', o)} />)}</View>
        <Stepper label="Longest caption" value={cfg.max_length} min={60} max={500} step={20} onChange={(v) => put('max_length', v)} />
        <Stepper label="Drops per day" value={cfg.daily_limit} min={0} max={2000} step={25} onChange={(v) => put('daily_limit', v)} />
        <View style={s.switchRow}>
          <Text style={[s.name, { flex: 1 }]}>Attach a matching affiliate offer when one fits</Text>
          <Switch value={cfg.affiliate} onValueChange={(v) => put('affiliate', v)} trackColor={{ true: T.primary, false: T.surfaceAlt }} thumbColor="#fff" />
        </View>
        {cfg.affiliate ? (
          <>
            <Text style={s.meta}>Offer categories it may match (none = all)</Text>
            <View style={s.chips}>{meta.categories.map((c) => <Chip key={c.id} label={c.label} on={cfg.categories.includes(c.id)} onPress={() => put('categories', flip(cfg.categories, c.id))} />)}</View>
          </>
        ) : null}
        <TouchableOpacity style={[a.btn, a.btnPrimary, !!busy && { opacity: 0.5 }]} disabled={!!busy}
          onPress={() => save({ emoji: cfg.emoji, max_length: cfg.max_length, daily_limit: cfg.daily_limit, affiliate: cfg.affiliate, categories: cfg.categories })}>
          <Text style={[a.btnText, { color: '#fff' }]}>Save</Text>
        </TouchableOpacity>
        {note ? <Text style={s.meta}>{note}</Text> : null}
      </View>

      <Text style={[s.name, { marginTop: rp(6) }]}>Latest</Text>
      {!st.recent.length ? <Text style={s.meta}>Nothing captioned yet.</Text> : st.recent.map((r) => (
        <View key={r.id} style={s.card}>
          <View style={{ flexDirection: 'row', gap: rp(10) }}>
            {r.thumb ? <Image source={{ uri: r.thumb }} style={s.thumb} /> : null}
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={[s.status, r.status === 'captioned' ? { color: T.success || T.primary } : r.status === 'needs_review' || r.status === 'failed' ? { color: T.danger } : { color: T.warn }]}>
                {STATUS_LABEL[r.status] || r.status}
              </Text>
              {r.style ? <Text style={s.meta}>{words(r.style)}{r.emotion ? `, ${words(r.emotion)}` : ''}{r.tones.length ? ` · ${r.tones.join(', ')}` : ''}{r.has_offer ? ' · offer' : ''}</Text> : null}
              <Text style={s.caption}>{r.caption || 'No caption'}</Text>
              {r.status === 'captioned' && r.original !== null ? <Text style={s.meta}>Before: {r.original || 'no caption'}</Text> : null}
            </View>
          </View>
          <View style={s.chips}>
            {r.status === 'captioned' && r.original !== null ? (
              <TouchableOpacity style={a.btn} disabled={busy === r.id} onPress={() => act(r.id, `/caption-ai/restore/${r.id}`)}><Text style={a.btnText}>Restore original</Text></TouchableOpacity>
            ) : null}
            <TouchableOpacity style={a.btn} disabled={busy === r.id} onPress={() => act(r.id, `/caption-ai/redo/${r.id}`)}><Text style={a.btnText}>Write again</Text></TouchableOpacity>
          </View>
        </View>
      ))}
    </>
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
          <Text style={s.meta}>{r.spend.analyses} drops read for about ${r.spend.usd.toFixed(2)}. A leader shows only once two or more groups each have 5+ posts and 500+ views. {r.note}</Text>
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
      <AdminHeader title="AI captions" sub="Caption tone and offers, and which captions perform." onBack={() => navigation.goBack()} />
      <View style={[s.chips, { paddingHorizontal: rp(14), paddingVertical: rp(10) }]}>
        <Chip label="Captions" on={tab === 'settings'} onPress={() => setTab('settings')} />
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
  caption: { color: T.text, fontSize: rf(14), lineHeight: rf(20) },
  status: { fontSize: rf(12), fontWeight: '800' },
  thumb: { width: rs(54), height: rs(72), borderRadius: 8, backgroundColor: T.surfaceAlt },
  err: { color: T.danger, fontSize: rf(13) },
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
  stepValue: { color: T.text, fontSize: rf(14), fontWeight: '800', minWidth: rs(44), textAlign: 'center' },
  row: { gap: 2, paddingTop: rp(6), borderTopWidth: 1, borderTopColor: T.border },
  rowKey: { color: T.text, fontSize: rf(13), fontWeight: '700', textTransform: 'capitalize' },
});
