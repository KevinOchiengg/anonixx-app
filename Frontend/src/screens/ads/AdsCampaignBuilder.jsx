/** A new campaign in four steps: the ad, who sees it, the budget, then pay. Web twin:
 * Web/components/adsmanager/CampaignBuilder.tsx. */
import React, { useState } from 'react';
import { Text, TextInput, TouchableOpacity, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Upload } from 'lucide-react-native';
import { adsCall } from '../../utils/adsApi';
import { uploadToR2 } from '../../utils/upload';
import { rf, rs, SPACING } from '../../utils/responsive';
import T from '../../utils/theme';
import AdPreview from '../../components/admin/AdPreview';
import AdTargeting, { EMPTY_TARGETING, hoursLabel, targetingBody } from '../../components/ads/AdTargeting';
import AdsPay from './AdsPay';
import { am, reachFor, usd } from './adsShared';

const STEPS = ['Ad', 'Audience', 'Budget', 'Pay'];
const BUDGETS = [10, 25, 50, 100, 250];

const Chip = ({ label, on, onPress }) => (
  <TouchableOpacity style={[am.chip, on && am.chipOn]} onPress={onPress} accessibilityState={{ selected: !!on }}>
    <Text style={[am.chipText, on && am.chipTextOn]}>{label}</Text>
  </TouchableOpacity>
);

export default function AdsCampaignBuilder({ rules, advertiser, onDone }) {
  const [step, setStep] = useState(0);
  const [media, setMedia] = useState(null);
  const [title, setTitle] = useState('');
  const [link, setLink] = useState(advertiser.website || '');
  const [cta, setCta] = useState(rules.ctas[0]);
  const [targeting, setTargeting] = useState(EMPTY_TARGETING);
  const [budget, setBudget] = useState(Math.max(25, rules.min_budget_usd));
  const [campaignId, setCampaignId] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const kind = media?.type === 'video' ? 'video' : 'image';

  const pick = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], quality: 0.85, videoMaxDuration: 60 });
    if (!r.canceled) setMedia(r.assets[0]);
  };

  const problem = [
    !media ? 'Add a photo or video.' : !title.trim() ? 'Write what your ad says.' : !/^https:\/\/\S+\.\S+/.test(link.trim()) ? 'Add the https:// link people go to.' : '',
    '',
    budget < rules.min_budget_usd ? `The smallest budget is ${usd(rules.min_budget_usd)}.` : '',
    '',
  ][step];

  const create = async () => {
    setError('');
    try {
      setBusy('Uploading…');
      const media_url = await uploadToR2(media.uri, kind, kind === 'video' ? 'video/mp4' : 'image/jpeg');
      setBusy('Saving…');
      const r = await adsCall('/ads-manager/campaigns', {
        body: { title: title.trim(), media_url, media_type: kind, link_url: link.trim(), cta, budget_usd: budget, ...targetingBody(targeting) },
      });
      setCampaignId(r.id);
      setStep(3);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };

  const next = () => {
    if (problem) { setError(problem); return; }
    setError('');
    if (step === 2) create(); else setStep(step + 1);
  };

  return (
    <View style={{ gap: SPACING.md }}>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {STEPS.map((s, i) => (
          <View key={s} style={{ flex: 1, paddingBottom: 6, borderBottomWidth: 3, borderColor: i === step ? T.primary : i < step ? 'rgba(255,99,74,0.45)' : T.border }}>
            <Text style={{ textAlign: 'center', fontSize: rf(12), fontFamily: 'DMSans-Bold', color: i === step ? T.primary : i < step ? T.text : T.textSecondary }}>{s}</Text>
          </View>
        ))}
      </View>

      <View style={am.card}>
        {step === 0 ? (
          <>
            <TouchableOpacity style={am.file} onPress={pick}>
              <Upload size={rs(16)} color={T.textSecondary} strokeWidth={2} />
              <Text style={am.fileText} numberOfLines={1}>{media ? `${kind === 'video' ? 'Video' : 'Photo'} added · change` : 'Choose a photo or video'}</Text>
            </TouchableOpacity>
            <Text style={am.label}>What it says</Text>
            <TextInput style={[am.input, { minHeight: rs(90), textAlignVertical: 'top' }]} value={title} onChangeText={setTitle} maxLength={500} multiline
              placeholder="The first line is the headline." placeholderTextColor={T.textMuted} />
            <Text style={am.label}>Link</Text>
            <TextInput style={am.input} value={link} onChangeText={(v) => setLink(v.trim())} autoCapitalize="none" keyboardType="url" placeholder="https://…" placeholderTextColor={T.textMuted} />
            <Text style={am.label}>Button</Text>
            <View style={am.chips}>{rules.ctas.map((c) => <Chip key={c} label={c} on={cta === c} onPress={() => setCta(c)} />)}</View>
            <Text style={am.hint}>No phone numbers, handles or chat links. Ads that sell a person or a meetup are never approved.</Text>
          </>
        ) : step === 1 ? (
          <AdTargeting value={targeting} onChange={setTargeting} interests={rules.interests} base="/ads-manager" />
        ) : step === 2 ? (
          <>
            <Text style={am.label}>Budget</Text>
            <View style={am.chips}>{BUDGETS.filter((b) => b >= rules.min_budget_usd).map((b) => <Chip key={b} label={usd(b)} on={budget === b} onPress={() => setBudget(b)} />)}</View>
            <TextInput style={am.input} value={String(budget)} onChangeText={(v) => setBudget(Number(v.replace(/[^0-9.]/g, '')) || 0)} keyboardType="decimal-pad" />
            <View style={{ padding: SPACING.sm, borderRadius: 14, backgroundColor: T.primaryDim, gap: 4 }}>
              <Text style={am.title}>About {reachFor(budget, rules.price_per_1000_usd).toLocaleString()} people</Text>
              <Text style={am.hint}>{usd(rules.price_per_1000_usd)} per 1,000 people reached. Each person counts once a day. Unspent budget is refunded if you stop.</Text>
            </View>
          </>
        ) : (
          <AdsPay campaignId={campaignId} budget={budget} rules={rules} phone={advertiser.phone} onPaid={onDone} />
        )}

        {error ? <Text style={am.err}>{error}</Text> : null}
        {step < 3 ? (
          <View style={[am.row, { justifyContent: 'flex-end' }]}>
            {step > 0 ? <TouchableOpacity style={am.ghost} disabled={!!busy} onPress={() => { setError(''); setStep(step - 1); }}><Text style={am.ghostText}>Back</Text></TouchableOpacity> : null}
            <TouchableOpacity style={[am.primary, !!busy && { opacity: 0.6 }]} disabled={!!busy} onPress={next}>
              <Text style={am.primaryText}>{busy || (step === 2 ? 'Continue to pay' : 'Next')}</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>

      {step < 3 ? (
        <View style={{ alignItems: 'center', gap: 6 }}>
          <AdPreview ad={{ title, advertiser_name: advertiser.name, advertiser_avatar: advertiser.logo_url, cta, media_url: media?.uri || null, media_type: kind }} />
          <Text style={am.hint}>
            {[...targeting.countries, ...targeting.places.map((k) => targeting.placeLabels[k] || k)].join(', ') || 'Everywhere'} · {hoursLabel(targeting.hoursStart, targeting.hoursEnd)} · {usd(budget)}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
