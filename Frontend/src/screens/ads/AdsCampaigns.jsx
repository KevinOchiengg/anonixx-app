/** Your campaigns: status, spend, reach, taps, results by area; pay, pause, stop (unspent budget is
 * refunded) and receipts. Web twin: Web/components/adsmanager/Campaigns.tsx. */
import React, { useState } from 'react';
import { Image, Text, TouchableOpacity, View } from 'react-native';
import { adsCall } from '../../utils/adsApi';
import { Alert, confirm } from '../../utils/confirm';
import { rs, SPACING } from '../../utils/responsive';
import T from '../../utils/theme';
import AdResults from '../../components/ads/AdResults';
import AdsPay from './AdsPay';
import { METHOD_LABEL, STATUS_LABEL, am, usd } from './adsShared';

const Btn = ({ label, onPress, disabled, primary }) => (
  <TouchableOpacity style={[primary ? am.primary : am.ghost, primary && { height: rs(40) }, disabled && { opacity: 0.5 }]} onPress={onPress} disabled={disabled}>
    <Text style={primary ? am.primaryText : am.ghostText}>{label}</Text>
  </TouchableOpacity>
);

const TONE = { approved: '#34d399', pending_review: '#fbbf24', rejected: '#fca5a5' };

export default function AdsCampaigns({ campaigns, rules, phone, onChange, onNew }) {
  const [open, setOpen] = useState('');
  const [paying, setPaying] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const act = async (id, fn) => {
    setBusy(id); setError('');
    try { await fn(); onChange(); } catch (e) { setError(e.message); } finally { setBusy(''); }
  };

  const stop = async (c) => {
    const left = Math.max(0, c.budget_usd - c.spent_usd);
    if (await confirm({ title: 'Stop this campaign?', message: `It leaves the feed for good. ${usd(left)} unspent is refunded.`, confirmLabel: 'Stop', tone: 'danger' })) {
      act(c.id, () => adsCall(`/ads-manager/campaigns/${c.id}/stop`, { method: 'POST' }));
    }
  };
  const remove = async (c) => {
    if (await confirm({ title: 'Delete this campaign?', message: "It hasn't been paid, so nothing is charged.", confirmLabel: 'Delete', tone: 'danger' })) {
      act(c.id, () => adsCall(`/ads-manager/campaigns/${c.id}`, { method: 'DELETE' }));
    }
  };

  const receipt = async (pid) => {
    try {
      const r = await adsCall(`/ads-manager/payments/${pid}`);
      const paid = r.status === 'paid';
      const when = new Date(r.paid_at || r.created_at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
      Alert.alert(paid ? 'Receipt' : `Invoice ${r.invoice || ''}`, [
        `${usd(r.usd)}${r.currency && r.currency !== 'USD' ? ` (${r.currency} ${Number(r.amount).toLocaleString()})` : ''} · ${METHOD_LABEL[r.method]}`,
        `${when} · ${paid ? 'Paid' : 'Awaiting payment'}${r.receipt_ref ? ` · ${r.receipt_ref}` : ''}`,
        `Billed to ${r.billed_to}${r.email ? `, ${r.email}` : ''}`,
        `Ad campaign: ${r.campaign}`,
        !paid && r.bank_details ? `\n${r.bank_details}` : '',
        paid ? '\nA printable copy is in Ads Manager on anonixx.com.' : '',
      ].filter(Boolean).join('\n'));
    } catch (e) {
      setError(e.message);
    }
  };

  if (!campaigns.length) {
    return (
      <View style={[am.card, { alignItems: 'center', paddingVertical: SPACING.xl }]}>
        <Text style={am.title}>No campaigns yet</Text>
        <Text style={[am.body, { textAlign: 'center' }]}>Show your business to people who are up at night and paying attention.</Text>
        <Btn label="Create a campaign" primary onPress={onNew} />
      </View>
    );
  }

  return (
    <View style={{ gap: SPACING.sm }}>
      {error ? <Text style={am.err}>{error}</Text> : null}
      {campaigns.map((c) => {
        const live = c.status === 'approved' || c.status === 'pending_review';
        const pct = c.budget_usd ? Math.min(100, Math.round((c.spent_usd / c.budget_usd) * 100)) : 0;
        const label = live && !c.active ? 'Paused' : c.payment?.status === 'pending' && c.status === 'unpaid' ? 'Payment pending' : STATUS_LABEL[c.status];
        const thumb = c.cover_url || (c.media_type === 'image' ? c.media_url : null);
        return (
          <View key={c.id} style={am.card}>
            <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
              {thumb ? <Image source={{ uri: thumb }} style={{ width: rs(44), height: rs(58), borderRadius: 10 }} /> : <View style={{ width: rs(44), height: rs(58), borderRadius: 10, backgroundColor: T.surfaceAlt }} />}
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={am.label} numberOfLines={1}>{c.title.split('\n')[0]}</Text>
                <Text style={[am.hint, { color: (live && !c.active ? '#fbbf24' : TONE[c.status]) || T.textSecondary, fontFamily: 'DMSans-Bold' }]}>{label}</Text>
              </View>
            </View>
            {c.review_note && c.status === 'rejected' ? <Text style={[am.note, am.noteBad]}>{c.review_note}</Text> : null}
            <View style={{ height: 6, borderRadius: 999, backgroundColor: T.surfaceAlt, overflow: 'hidden' }}>
              <View style={{ width: `${pct}%`, height: '100%', backgroundColor: T.primary }} />
            </View>
            <Text style={am.hint}>{usd(c.spent_usd)} of {usd(c.budget_usd)} · {c.reached.toLocaleString()} of ~{c.views_cap.toLocaleString()} people · {c.taps} taps · {c.tap_rate}% tap rate</Text>
            {c.refund ? <Text style={am.hint}>Refund {usd(c.refund.usd)}: {c.refund.status === 'refunded' ? 'sent' : 'on its way'}</Text> : null}
            {open === c.id ? <AdResults path={`/ads-manager/campaigns/${c.id}/report`} /> : null}
            {paying === c.id ? <AdsPay campaignId={c.id} budget={c.budget_usd} rules={rules} phone={phone} onPaid={() => { setPaying(''); onChange(); }} /> : null}
            <View style={am.row}>
              {c.status === 'unpaid' ? (
                <>
                  <Btn label={paying === c.id ? 'Close' : 'Pay'} primary onPress={() => setPaying(paying === c.id ? '' : c.id)} />
                  <Btn label="Delete" disabled={busy === c.id} onPress={() => remove(c)} />
                </>
              ) : <Btn label={open === c.id ? 'Hide results' : 'Results'} onPress={() => setOpen(open === c.id ? '' : c.id)} />}
              {live ? (
                <>
                  <Btn label={c.active ? 'Pause' : 'Resume'} disabled={busy === c.id}
                    onPress={() => act(c.id, () => adsCall(`/ads-manager/campaigns/${c.id}`, { method: 'PATCH', body: { active: !c.active } }))} />
                  <Btn label="Stop" disabled={busy === c.id} onPress={() => stop(c)} />
                </>
              ) : null}
              {c.payment && !['cancelled', 'failed'].includes(c.payment.status) ? (
                <Btn label={c.payment.status === 'paid' ? 'Receipt' : 'Invoice'} onPress={() => receipt(c.payment.id)} />
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}
