/** Ads Manager: advertise on Anonixx and pay Anonixx directly. Verify once, then create, pay for and
 * track campaigns. Web twin: Web/components/adsmanager/AdsManager.tsx (anonixx.com/ads-manager). */
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { ArrowLeft } from 'lucide-react-native';
import { useAuth } from '../../context/AuthContext';
import { adsCall } from '../../utils/adsApi';
import { rf, rs, SPACING, HIT_SLOP } from '../../utils/responsive';
import T from '../../utils/theme';
import AdsAccount from './AdsAccount';
import AdsCampaignBuilder from './AdsCampaignBuilder';
import AdsCampaigns from './AdsCampaigns';
import { am } from './adsShared';

const TABS = [['campaigns', 'Campaigns'], ['new', 'New campaign'], ['account', 'Account']];

export default function AdsManagerScreen({ navigation, route }) {
  const { isAuthenticated, user } = useAuth();
  const [rules, setRules] = useState(null);
  const [advertiser, setAdvertiser] = useState(undefined);
  const [campaigns, setCampaigns] = useState(null);
  const [tab, setTab] = useState('campaigns');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(() => {
    adsCall('/ads-manager/campaigns').then((r) => setCampaigns(r.campaigns)).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!isAuthenticated) { navigation.navigate('AuthNav', { screen: 'Login' }); return; }
    adsCall('/ads-manager/rules').then(setRules).catch((e) => setError(e.message));
    adsCall('/ads-manager/me').then((r) => setAdvertiser(r.advertiser)).catch(() => setAdvertiser(null));
  }, [isAuthenticated, navigation]);

  // Opening the screen re-checks card and PayPal payments made in the browser.
  useFocusEffect(useCallback(() => { if (isAuthenticated) load(); }, [isAuthenticated, load]));

  // Opened from a checkout's return link (anonixx.com/ads-manager?paid=…).
  const paidId = route?.params?.paid;
  useEffect(() => {
    if (!paidId || !isAuthenticated) return;
    setNote('Checking your payment…');
    adsCall(`/ads-manager/payments/${paidId}/confirm`, { method: 'POST' })
      .then((r) => setNote(r.status === 'paid' ? 'Paid. Your campaign is in review, usually within a day.' : 'Payment not confirmed yet. It updates here once the provider confirms.'))
      .catch(() => setNote(''))
      .finally(load);
  }, [paidId, isAuthenticated, load]);

  const verified = advertiser?.status === 'approved';
  const view = !verified ? 'account' : tab;
  const ready = rules && advertiser !== undefined;

  let content;
  if (!ready) content = error ? <Text style={am.err}>{error}</Text> : <ActivityIndicator color={T.primary} style={{ marginTop: rs(30) }} />;
  else if (!user?.age_verified) {
    content = <View style={am.card}><Text style={am.title}>Confirm you're 18+</Text><Text style={am.body}>Advertisers must be adults. Confirm your age, then come back.</Text></View>;
  } else if (view === 'account') {
    content = advertiser?.status === 'pending' && advertiser.has_document ? (
      <View style={am.card}><Text style={am.title}>Verification in progress</Text><Text style={am.body}>We're checking {advertiser.name}. You'll get a notification, usually within a day.</Text></View>
    ) : verified ? (
      <View style={am.card}>
        <Text style={am.title}>{advertiser.name}</Text>
        <Text style={am.hint}>Verified · {rules.categories.find((c) => c.id === advertiser.category)?.label} · {advertiser.email}</Text>
      </View>
    ) : <AdsAccount rules={rules} advertiser={advertiser} onSaved={setAdvertiser} />;
  } else if (view === 'new') {
    content = <AdsCampaignBuilder rules={rules} advertiser={advertiser} onDone={() => { setTab('campaigns'); load(); }} />;
  } else {
    content = campaigns === null ? <ActivityIndicator color={T.primary} style={{ marginTop: rs(30) }} />
      : <AdsCampaigns campaigns={campaigns} rules={rules} phone={advertiser?.phone} onChange={load} onNew={() => setTab('new')} />;
  }

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <View style={s.top}>
        <TouchableOpacity style={s.round} onPress={() => navigation.goBack()} hitSlop={HIT_SLOP} accessibilityLabel="Back">
          <ArrowLeft size={rs(20)} color={T.text} strokeWidth={2} />
        </TouchableOpacity>
        <Text style={s.title}>Ads Manager</Text>
      </View>
      {verified ? (
        <View style={s.tabs}>
          {TABS.map(([k, l]) => (
            <TouchableOpacity key={k} style={[s.tab, view === k && s.tabOn]} onPress={() => setTab(k)} accessibilityState={{ selected: view === k }}>
              <Text style={[s.tabText, view === k && s.tabTextOn]}>{l}</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
          {note ? <Text style={am.note}>{note}</Text> : null}
          {ready && error ? <Text style={am.err}>{error}</Text> : null}
          {content}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.background },
  top: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm },
  round: { width: rs(40), height: rs(40), borderRadius: rs(20), alignItems: 'center', justifyContent: 'center', backgroundColor: T.surface, borderWidth: 1, borderColor: T.border },
  title: { flex: 1, color: T.text, fontSize: rf(20), fontFamily: 'DMSans-Bold' },
  tabs: { flexDirection: 'row', gap: 6, marginHorizontal: SPACING.md, padding: 4, borderRadius: 999, backgroundColor: T.surface, borderWidth: 1, borderColor: T.border },
  tab: { flex: 1, height: rs(36), borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  tabOn: { backgroundColor: T.primaryDim },
  tabText: { color: T.textSecondary, fontSize: rf(13), fontFamily: 'DMSans-Bold' },
  tabTextOn: { color: T.primary },
  body: { padding: SPACING.md, gap: SPACING.md, paddingBottom: SPACING.xxl },
});
