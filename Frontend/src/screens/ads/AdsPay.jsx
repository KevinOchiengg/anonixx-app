/** Paying for a campaign (web twin: Web/components/adsmanager/PayPanel.tsx). Card and PayPal open in the
 * browser and are confirmed when you come back; M-Pesa sends a prompt to the phone; bank shows an invoice. */
import React, { useEffect, useRef, useState } from 'react';
import { AppState, Linking, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { adsCall } from '../../utils/adsApi';
import T from '../../utils/theme';
import { METHOD_LABEL, am, usd } from './adsShared';

export default function AdsPay({ campaignId, budget, rules, phone, onPaid }) {
  const [method, setMethod] = useState(rules.methods[0] || '');
  const [mpesa, setMpesa] = useState(phone || '');
  const [started, setStarted] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const timer = useRef(null);

  useEffect(() => () => clearInterval(timer.current), []);

  // Back from the browser checkout: ask the provider whether it went through.
  useEffect(() => {
    if (!started?.checkout_url) return undefined;
    const sub = AppState.addEventListener('change', async (s) => {
      if (s !== 'active') return;
      const r = await adsCall(`/ads-manager/payments/${started.payment_id}/confirm`, { method: 'POST' }).catch(() => null);
      if (r?.status === 'paid') onPaid();
    });
    return () => sub.remove();
  }, [started, onPaid]);

  const start = async () => {
    if (!method) return;
    setError(''); setBusy(true);
    try {
      const r = await adsCall(`/ads-manager/campaigns/${campaignId}/pay`, { body: { method, ...(method === 'mpesa' ? { phone: mpesa } : {}) } });
      setStarted(r);
      if (r.checkout_url) Linking.openURL(r.checkout_url).catch(() => setError("Couldn't open the payment page."));
      if (r.method === 'mpesa') {
        timer.current = setInterval(async () => {
          const p = await adsCall(`/ads-manager/payments/${r.payment_id}`).catch(() => null);
          if (p?.status === 'paid') { clearInterval(timer.current); onPaid(); }
          if (p?.status === 'failed') { clearInterval(timer.current); setStarted(null); setError("The M-Pesa payment didn't go through. Try again."); }
        }, 4000);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (!rules.methods.length) return <Text style={am.body}>Payments open soon. Your campaign is saved; pay from Campaigns once they do.</Text>;

  if (started?.method === 'bank') {
    return (
      <View style={{ gap: 10 }}>
        <Text style={am.title}>Invoice {started.invoice}</Text>
        <Text style={am.body}>Send {usd(budget)} with {started.invoice} as the reference.</Text>
        <Text style={am.note} selectable>{started.bank_details}</Text>
        <Text style={am.hint}>Your campaign goes to review once the money arrives. You'll get a notification.</Text>
        <TouchableOpacity style={am.ghost} onPress={onPaid}><Text style={am.ghostText}>Done</Text></TouchableOpacity>
      </View>
    );
  }
  if (started?.method === 'mpesa') {
    return <Text style={am.note}>Check your phone and enter your M-Pesa PIN to pay KES {Number(started.amount || 0).toLocaleString()}. This updates by itself.</Text>;
  }
  if (started?.checkout_url) {
    return <Text style={am.note}>Finish paying in your browser, then come back here.</Text>;
  }

  return (
    <View style={{ gap: 10 }}>
      <Text style={am.title}>Pay {usd(budget)}</Text>
      <View style={am.chips}>
        {rules.methods.map((m) => (
          <TouchableOpacity key={m} style={[am.chip, method === m && am.chipOn]} onPress={() => setMethod(m)} accessibilityState={{ selected: method === m }}>
            <Text style={[am.chipText, method === m && am.chipTextOn]}>
              {METHOD_LABEL[m]}{m === 'mpesa' ? ` · KES ${Math.ceil(budget * rules.usd_to_kes).toLocaleString()}` : ''}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      {method === 'mpesa' ? (
        <TextInput style={am.input} value={mpesa} onChangeText={setMpesa} keyboardType="phone-pad" placeholder="07…" placeholderTextColor={T.textMuted} />
      ) : null}
      {error ? <Text style={am.err}>{error}</Text> : null}
      <TouchableOpacity style={[am.primary, (busy || !method) && { opacity: 0.6 }]} onPress={start} disabled={busy || !method}>
        <Text style={am.primaryText}>{busy ? 'Starting…' : `Pay ${usd(budget)}`}</Text>
      </TouchableOpacity>
      <Text style={am.hint}>Your campaign goes to review once paid. If it isn't approved, you get your money back.</Text>
    </View>
  );
}
