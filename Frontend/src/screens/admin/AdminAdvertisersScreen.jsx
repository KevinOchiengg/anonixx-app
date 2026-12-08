/** Ads Manager admin (super admin): verify advertisers, review paid campaigns, confirm bank transfers
 * and send refunds. Web twin: Web/app/admin/advertisers. */
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, Linking, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL } from '../../config/api';
import AdPreview from '../../components/admin/AdPreview';
import { confirm, prompt } from '../../utils/confirm';
import { rf, rp, rs, FONT, RADIUS } from '../../utils/responsive';
import T from '../../utils/theme';
import { METHOD_LABEL, STATUS_LABEL, usd } from '../ads/adsShared';
import { apiFetch, AdminHeader, a } from './adminShared';

const TABS = [['verify', 'Verify'], ['review', 'Review ads'], ['payments', 'Payments'], ['campaigns', 'Campaigns']];

const reasonOf = () => prompt({
  title: 'Reject: tell them why', message: 'They see this and can fix it.', confirmLabel: 'Reject', tone: 'danger',
  fields: [{ name: 'note', label: 'Reason', placeholder: 'e.g. The ID photo is blurry.' }],
  validate: (v) => (v.note ? null : 'Write a reason.'),
});

const Btn = ({ label, onPress, disabled, tone }) => (
  <TouchableOpacity style={[a.btn, tone === 'primary' && a.btnPrimary, tone === 'danger' && a.btnDanger, disabled && { opacity: 0.5 }]} onPress={onPress} disabled={disabled}>
    <Text style={[a.btnText, tone === 'primary' && { color: '#fff' }]}>{label}</Text>
  </TouchableOpacity>
);

export default function AdminAdvertisersScreen({ navigation }) {
  const [tab, setTab] = useState('verify');
  const [overview, setOverview] = useState(null);
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [doc, setDoc] = useState(null);

  const load = useCallback(async () => {
    setError(''); setRows(null);
    const ov = await apiFetch('/ads-manager/admin/overview');
    if (ov.ok) setOverview(ov.data);
    const path = tab === 'verify' ? '/ads-manager/admin/advertisers?status=pending'
      : tab === 'review' ? '/ads-manager/admin/campaigns?status=pending_review'
      : tab === 'campaigns' ? '/ads-manager/admin/campaigns?status=all' : '/ads-manager/admin/payments';
    const { ok, data } = await apiFetch(path);
    if (!ok) { setError(data?.detail || 'Could not load.'); setRows([]); return; }
    setRows(tab === 'verify' ? (data.advertisers || []).filter((x) => x.has_document) : tab === 'payments' ? data : data.campaigns || []);
  }, [tab]);
  useEffect(() => { load(); }, [load]);

  const run = async (id, path, body) => {
    setBusy(id);
    const { ok, data } = await apiFetch(path, { method: 'POST', body });
    setBusy('');
    if (!ok) setError(typeof data?.detail === 'string' ? data.detail : 'That did not work.');
    load();
  };

  const openDoc = async (adv) => {
    const token = await AsyncStorage.getItem('token');
    setDoc({ uri: `${API_BASE_URL}/api/v1/ads-manager/admin/advertisers/${adv.id}/document`, headers: { Authorization: `Bearer ${token}` } });
  };

  const decide = async (kind, id, approve) => {
    const v = approve ? { note: '' } : await reasonOf();
    if (!v) return;
    run(id, `/ads-manager/admin/${kind}/${id}/decision`, { approve, note: v.note || null });
  };

  const markPaid = async (p) => {
    const v = await prompt({
      title: `Mark ${p.invoice} paid?`, message: `Only once ${usd(p.usd)} is in the bank account.`, confirmLabel: 'Mark paid',
      fields: [{ name: 'reference', label: 'Bank reference' }], validate: (x) => (x.reference ? null : 'Enter the bank reference.'),
    });
    if (v) run(p.id, `/ads-manager/admin/payments/${p.id}/mark-paid`, { reference: v.reference });
  };

  const sendRefund = async (r) => {
    if (r.automatic) {
      if (await confirm({ title: `Refund ${usd(r.usd)}?`, message: `It goes back through ${METHOD_LABEL[r.method]} to ${r.advertiser}.`, confirmLabel: 'Refund' })) {
        run(r.id, `/ads-manager/admin/refunds/${r.id}/send`, {});
      }
      return;
    }
    const v = await prompt({
      title: `Refund ${usd(r.usd)} by ${METHOD_LABEL[r.method]}`, message: `Send it to ${r.advertiser} (${r.method === 'mpesa' ? r.phone : r.email}) first, then enter the reference.`,
      confirmLabel: 'Mark sent', fields: [{ name: 'reference', label: 'Reference' }], validate: (x) => (x.reference ? null : 'Enter the reference.'),
    });
    if (v) run(r.id, `/ads-manager/admin/refunds/${r.id}/send`, { reference: v.reference });
  };

  const count = {
    verify: overview?.advertisers_pending, review: overview?.campaigns_pending,
    payments: (overview?.bank_pending || 0) + (overview?.refunds_due || 0), campaigns: overview?.running,
  };

  let list = null;
  if (!rows) list = <ActivityIndicator color={T.primary} style={{ marginTop: rs(20) }} />;
  else if (tab === 'verify') {
    list = rows.length ? rows.map((x) => (
      <View key={x.id} style={s.card}>
        <Text style={s.name}>{x.name} · {x.kind}</Text>
        <Text style={s.meta}>{x.category} · {x.country} · {x.email} · {x.phone}</Text>
        <Text style={s.meta}>{x.website || 'No website'}{x.reg_number ? ` · Reg ${x.reg_number}` : ''}</Text>
        <View style={s.actions}>
          <Btn label="View document" onPress={() => openDoc(x)} />
          <Btn label="Reject" tone="danger" disabled={busy === x.id} onPress={() => decide('advertisers', x.id, false)} />
          <Btn label="Verify" tone="primary" disabled={busy === x.id} onPress={() => decide('advertisers', x.id, true)} />
        </View>
      </View>
    )) : <Text style={a.emptyText}>Nobody waiting.</Text>;
  } else if (tab === 'payments') {
    list = (
      <>
        <Text style={s.section}>Bank transfers waiting</Text>
        {rows.bank?.length ? rows.bank.map((p) => (
          <View key={p.id} style={s.card}>
            <Text style={s.name}>{p.invoice} · {usd(p.usd)}</Text>
            <Text style={s.meta}>{p.advertiser} · {p.email}</Text>
            <View style={s.actions}><Btn label="Mark paid" tone="primary" disabled={busy === p.id} onPress={() => markPaid(p)} /></View>
          </View>
        )) : <Text style={a.emptyText}>None.</Text>}
        <Text style={s.section}>Refunds to send</Text>
        {rows.refunds?.length ? rows.refunds.map((r) => (
          <View key={r.id} style={s.card}>
            <Text style={s.name}>{usd(r.usd)} · {METHOD_LABEL[r.method]}</Text>
            <Text style={s.meta}>{r.advertiser} · {r.reason}</Text>
            <View style={s.actions}><Btn label={r.automatic ? 'Refund now' : 'Mark sent'} tone="primary" disabled={busy === r.id} onPress={() => sendRefund(r)} /></View>
          </View>
        )) : <Text style={a.emptyText}>None.</Text>}
      </>
    );
  } else {
    list = rows.length ? rows.map((c) => (
      <View key={c.id} style={s.card}>
        <View style={{ alignItems: 'center' }}>
          <AdPreview ad={{ title: c.title, advertiser_name: c.advertiser_name, advertiser_avatar: c.advertiser_avatar, cta: c.cta, media_url: c.media_url, media_type: c.media_type }} />
        </View>
        <Text style={s.name}>{c.advertiser_name} · {STATUS_LABEL[c.status]}</Text>
        <Text style={[s.meta, { color: T.primary }]} onPress={() => Linking.openURL(c.link_url).catch(() => {})}>{c.link_url}</Text>
        <Text style={s.meta}>{usd(c.budget_usd)} · {c.payment ? `${METHOD_LABEL[c.payment.method]} ${c.payment.status}` : 'unpaid'} · {[...c.countries, ...c.places].join(', ') || 'Everywhere'}</Text>
        {tab === 'campaigns' ? <Text style={s.meta}>{usd(c.spent_usd)} spent · {c.reached.toLocaleString()} reached · {c.taps} taps</Text> : null}
        {tab === 'review' ? (
          <View style={s.actions}>
            <Btn label="Reject and refund" tone="danger" disabled={busy === c.id} onPress={() => decide('campaigns', c.id, false)} />
            <Btn label="Approve" tone="primary" disabled={busy === c.id} onPress={() => decide('campaigns', c.id, true)} />
          </View>
        ) : null}
      </View>
    )) : <Text style={a.emptyText}>Nothing here.</Text>;
  }

  return (
    <SafeAreaView style={a.safe} edges={['top']}>
      <AdminHeader title="Advertisers" onBack={() => navigation.goBack()} />
      {overview ? <Text style={s.summary}>{usd(overview.revenue_usd)} earned · {overview.running} running</Text> : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.tabs} style={{ flexGrow: 0 }}>
        {TABS.map(([k, l]) => (
          <TouchableOpacity key={k} onPress={() => setTab(k)} style={[s.chip, tab === k && s.chipOn]}>
            <Text style={[s.chipText, tab === k && s.chipTextOn]}>{count[k] ? `${l} · ${count[k]}` : l}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
      <ScrollView contentContainerStyle={a.listContent}>
        {error ? <Text style={s.err}>{error}</Text> : null}
        {list}
      </ScrollView>
      <Modal visible={!!doc} transparent animationType="fade" onRequestClose={() => setDoc(null)}>
        <TouchableOpacity style={s.docBack} activeOpacity={1} onPress={() => setDoc(null)}>
          {doc ? <Image source={doc} style={s.docImg} resizeMode="contain" /> : null}
          <Text style={s.meta}>PDFs open on the website: Admin → Advertisers. Tap to close.</Text>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  summary: { color: T.textSecondary, fontSize: FONT.xs, paddingHorizontal: rp(16) },
  tabs: { paddingHorizontal: rp(14), paddingVertical: rp(10), gap: rp(8) },
  chip: { paddingHorizontal: rp(12), paddingVertical: rp(7), borderRadius: RADIUS.full, borderWidth: 1, borderColor: T.border },
  chipOn: { borderColor: T.primary, backgroundColor: 'rgba(255,99,74,0.12)' },
  chipText: { color: T.textSecondary, fontSize: FONT.xs, fontWeight: '700' },
  chipTextOn: { color: T.primary },
  card: { padding: rp(14), borderRadius: RADIUS.lg, backgroundColor: T.surface, borderWidth: 1, borderColor: T.border, gap: rp(6), marginBottom: rp(10) },
  name: { color: T.text, fontSize: rf(15), fontWeight: '800' },
  meta: { color: T.textSecondary, fontSize: rf(12.5), lineHeight: rf(18) },
  section: { color: T.text, fontSize: rf(15), fontWeight: '800', marginVertical: rp(8) },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: rp(8), marginTop: rp(4) },
  err: { color: T.danger, marginBottom: rp(8) },
  docBack: { flex: 1, backgroundColor: 'rgba(0,0,0,0.9)', alignItems: 'center', justifyContent: 'center', padding: rp(16), gap: rp(10) },
  docImg: { width: '100%', height: '80%' },
});
