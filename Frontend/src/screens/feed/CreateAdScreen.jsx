/** Promote a drop, your Room or a business, step by step: what, the ad (with up to two more versions to
 * test), who sees it, goal and budget, review and pay. Paid per view from a budget held up front
 * (backend ads.py /ads/campaigns). Web twin: Web/components/CreateAdPage.tsx. */
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator, Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { useSelector } from 'react-redux';
import { ArrowLeft, Check } from 'lucide-react-native';

import { rs, rf, rp, SPACING, FONT, RADIUS, HIT_SLOP } from '../../utils/responsive';
import { useToast } from '../../components/ui/Toast';
import { uploadToR2 } from '../../utils/upload';
import { adsCall } from '../../utils/adsApi';
import T from '../../utils/theme';
import useDraft from '../../hooks/useDraft';
import AdPreview from '../../components/admin/AdPreview';
import AdTargeting, { EMPTY_TARGETING, hoursLabel, targetingBody } from '../../components/ads/AdTargeting';

const STEPS = ['Promote', 'Your ad', 'Audience', 'Budget', 'Review'];
const BUDGETS = [50, 100, 250, 500, 1000];
const GENDERS = [{ id: 'female', label: 'Women' }, { id: 'male', label: 'Men' }, { id: 'nonbinary', label: 'Non-binary' }];
const FIRST_CTA = { drop: 'Link Up', room: 'Visit my Room', business: 'Shop now' };
const AUDIENCES = [
  { id: 'spenders', label: 'People who spend', hint: 'Only people who buy coins or pay for link ups.' },
  { id: 'retarget', label: "Saw your ads, didn't tap", hint: 'Only people who saw your other ads in the last 30 days.' },
  { id: 'lookalike', label: 'People like your tappers', hint: 'Favours people similar to those who tap your ads.' },
];

const Chip = ({ on, label, onPress }) => (
  <TouchableOpacity onPress={onPress} style={[s.chip, on && s.chipOn]} activeOpacity={0.8}>
    <Text style={[s.chipText, on && s.chipTextOn]}>{label}</Text>
  </TouchableOpacity>
);

async function pickMedia(logoOnly = false) {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return null;
  const r = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: logoOnly ? ['images'] : ['images', 'videos'], quality: 0.85,
    ...(logoOnly ? { allowsEditing: true, aspect: [1, 1] } : {}),
  });
  return !r.canceled && r.assets?.[0] ? r.assets[0] : null;
}

async function upload(asset) {
  const media_type = asset.type === 'video' ? 'video' : 'image';
  return { media_url: await uploadToR2(asset.uri, media_type, media_type === 'video' ? 'video/mp4' : 'image/jpeg'), media_type };
}

export default function CreateAdScreen({ navigation }) {
  const { showToast } = useToast();
  const balance = useSelector((st) => st.coins?.balance ?? 0);
  const me = useSelector((st) => st.auth?.user);
  const [rules, setRules] = useState(null);
  const [drops, setDrops] = useState(null);
  const [step, setStep] = useState(0);
  const [target, setTarget] = useState('drop');
  const [dropId, setDropId] = useState(null);
  const [title, setTitle, clearTitle] = useDraft('ad:title', '');
  const [cta, setCta] = useState('Link Up');
  const [media, setMedia] = useState(null);
  const [versions, setVersions] = useState([]);
  const [brand, setBrand] = useState('');
  const [site, setSite] = useState('');
  const [logo, setLogo] = useState(null);
  const [targeting, setTargeting] = useState(EMPTY_TARGETING);
  const [estimate, setEstimate] = useState(null);
  const [audiences, setAudiences] = useState([]);
  const [genders, setGenders] = useState([]);
  const [ageMin, setAgeMin] = useState('');
  const [ageMax, setAgeMax] = useState('');
  const [goal, setGoal] = useState('reach');
  const [budget, setBudget] = useState(100);
  const [daily, setDaily] = useState('');
  const [busy, setBusy] = useState(false);
  const [needCoins, setNeedCoins] = useState(false);

  useEffect(() => {
    adsCall('/ads/campaigns/rules').then(setRules).catch(() => {});
    adsCall('/ads/my-drops').then((r) => setDrops(r.drops || [])).catch(() => setDrops([]));
  }, []);

  const business = target === 'business';
  const base = (business ? rules?.business_per_1000 : rules?.coins_per_1000) ?? (business ? 80 : 50);
  const layers = Number(targeting.places.length > 0) + Number(targeting.interests.length > 0 || audiences.length > 0);
  const extraPct = (rules?.surcharge_pct ?? 20) * layers;
  const rate = Math.ceil((base * (100 + extraPct)) / 100);
  const ctas = (business ? rules?.business_ctas : rules?.ctas) || (business ? ['Shop now', 'Learn more', 'Visit site'] : ['Link Up', 'See more', 'Visit my Room']);
  const maxExtra = (rules?.max_versions ?? 3) - 1;
  const choose = (t) => { setTarget(t); setCta(FIRST_CTA[t]); };
  const views = Math.floor((budget * 1000) / rate);
  const has = (id) => audiences.includes(id);
  const extra = {
    genders, age_min: ageMin ? Number(ageMin) : null, age_max: ageMax ? Number(ageMax) : null,
    spenders: has('spenders'), retarget: has('retarget'),
  };
  const setVersion = (i, patch) => setVersions((cur) => cur.map((v, j) => (j === i ? { ...v, ...patch } : v)));

  const problem = () => {
    if (step === 0 && target === 'drop' && !dropId) return 'Pick the drop you want to promote.';
    if (step === 0 && business && !brand.trim()) return 'Add your business name.';
    if (step === 0 && business && !/^https:\/\/[^\s/]+\.[^\s]+$/.test(site.trim())) return 'Use a full https:// link to your site.';
    if (step === 1 && !title.trim()) return 'Write what your ad says.';
    if (step === 1 && target !== 'drop' && !media) return 'Add a photo or video for your ad.';
    if (step === 1 && versions.some((v) => !v.title.trim() && !v.media)) return 'Give each extra version a caption or a photo, or remove it.';
    if (step === 2 && ageMin && Number(ageMin) < 18) return 'Ads only reach people 18 and over.';
    if (step === 2 && ageMin && ageMax && Number(ageMin) > Number(ageMax)) return 'The youngest age has to be under the oldest.';
    if (step === 2 && estimate?.too_narrow) return 'Too few people match. Add more places or interests.';
    return '';
  };

  const next = () => {
    const why = problem();
    if (why) { showToast({ type: 'warning', message: why }); return; }
    setStep((v) => Math.min(v + 1, STEPS.length - 1));
  };

  const submit = async () => {
    setBusy(true); setNeedCoins(false);
    try {
      const main = media ? await upload(media) : { media_url: null, media_type: 'image' };
      const variants = [];
      for (const v of versions) variants.push({ title: v.title.trim(), ...(v.media ? await upload(v.media) : {}) });
      const advertiser_avatar = business && logo ? await uploadToR2(logo.uri, 'image', 'image/jpeg') : null;
      await adsCall('/ads/campaigns', {
        body: {
          target_type: target, drop_id: target === 'drop' ? dropId : null, title: title.trim(), cta, ...main,
          ...targetingBody(targeting), genders,
          age_min: ageMin ? Number(ageMin) : null, age_max: ageMax ? Number(ageMax) : null,
          spenders: has('spenders'), retarget: has('retarget'), lookalike: has('lookalike'), goal, variants,
          budget_coins: budget, daily_coins: daily ? Number(daily) : null,
          ...(business ? { advertiser_name: brand.trim(), advertiser_avatar, link_url: site.trim() } : {}),
        },
      });
      clearTitle();
      showToast({ type: 'success', message: `Sent for review. ${budget} coins are held until it runs.` });
      navigation.replace('MyAds');
    } catch (e) {
      if (e.status === 402 || e.code === 'coins_short') setNeedCoins(true);
      showToast({ type: 'error', message: e.message });
    } finally {
      setBusy(false);
    }
  };

  const header = (
    <View style={s.header}>
      <TouchableOpacity onPress={() => (step > 0 ? setStep(step - 1) : navigation.goBack())} hitSlop={HIT_SLOP}>
        <ArrowLeft size={rs(22)} color={T.text} />
      </TouchableOpacity>
      <Text style={s.headerTitle}>New ad</Text>
      <View style={{ width: rs(22) }} />
    </View>
  );

  if (rules && !rules.can_advertise) {
    return (
      <SafeAreaView style={s.safe} edges={['top']}>
        {header}
        <View style={s.center}><Text style={s.h}>Not yet</Text><Text style={s.muted}>{rules.reason}</Text></View>
      </SafeAreaView>
    );
  }

  const selected = drops?.find((d) => d.id === dropId);
  const label = (id) => rules?.interests?.find((i) => i.id === id)?.label || id;
  const where = [...targeting.countries, ...targeting.places.map((k) => targeting.placeLabels[k] || k)];
  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      {header}
      <View style={s.steps}>
        {STEPS.map((name, i) => (
          <View key={name} style={[s.step, i <= step && s.stepDone, i === step && s.stepOn]}>
            <Text style={[s.stepText, i === step && { color: T.primary }]} numberOfLines={1}>{name}</Text>
          </View>
        ))}
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
          {step === 0 ? (
            <>
              <Text style={s.h}>What do you want to promote?</Text>
              <View style={s.chips}>
                <Chip on={target === 'drop'} label="A drop" onPress={() => choose('drop')} />
                <Chip on={target === 'room'} label="My Room" onPress={() => choose('room')} />
                <Chip on={business} label="A business" onPress={() => choose('business')} />
              </View>
              {target === 'drop' ? (
                drops === null ? <ActivityIndicator color={T.primary} /> : drops.length === 0 ? (
                  <Text style={s.muted}>You have no live drops. Post one first, or promote your Room.</Text>
                ) : drops.map((d) => (
                  <TouchableOpacity key={d.id} style={[s.option, dropId === d.id && s.optionOn]} onPress={() => setDropId(d.id)} activeOpacity={0.8}>
                    <Text style={s.optionText} numberOfLines={2}>{d.confession || 'Drop with media'}</Text>
                  </TouchableOpacity>
                ))
              ) : business ? (
                <>
                  <Text style={s.muted}>Sell a product, shop or service. Your ad shows your business, never your account.</Text>
                  <Text style={s.label}>Business name</Text>
                  <TextInput style={s.input} value={brand} onChangeText={setBrand} maxLength={40} placeholder="e.g. Velvet Store" placeholderTextColor={T.textMuted} />
                  <Text style={s.label}>Website link</Text>
                  <TextInput style={s.input} value={site} onChangeText={setSite} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="https://" placeholderTextColor={T.textMuted} />
                  <TouchableOpacity style={s.logoBtn} onPress={async () => { const a = await pickMedia(true); if (a) setLogo(a); }} activeOpacity={0.85}>
                    {logo ? <Image source={{ uri: logo.uri }} style={s.logo} /> : <View style={[s.logo, s.logoEmpty]} />}
                    <Text style={s.ghostText}>{logo ? 'Change logo' : 'Add a logo (optional)'}</Text>
                  </TouchableOpacity>
                </>
              ) : <Text style={s.muted}>People who tap your ad land in your Room.</Text>}
            </>
          ) : null}

          {step === 1 ? (
            <>
              <Text style={s.h}>Your ad</Text>
              <TextInput style={[s.input, { minHeight: rs(110) }]} value={title} onChangeText={setTitle} maxLength={900} multiline textAlignVertical="top"
                placeholder="What it says (first line shows in bold)" placeholderTextColor={T.textMuted} />
              <TouchableOpacity style={s.ghostBtn} onPress={async () => { const a = await pickMedia(); if (a) setMedia(a); }} activeOpacity={0.85}>
                <Text style={s.ghostText}>{media ? `${media.type === 'video' ? 'Video' : 'Photo'} picked · change` : target === 'drop' ? "Add a photo or video (or use the drop's)" : 'Add a photo or video'}</Text>
              </TouchableOpacity>
              {media && media.type !== 'video' ? <Image source={{ uri: media.uri }} style={s.preview} /> : null}
              <Text style={s.label}>Button</Text>
              <View style={s.chips}>
                {ctas.map((c) => <Chip key={c} on={cta === c} label={c} onPress={() => setCta(c)} />)}
              </View>

              {versions.map((v, i) => (
                <View key={i} style={s.version}>
                  <View style={s.versionHead}>
                    <Text style={s.versionTitle}>Version {'BC'[i]}</Text>
                    <TouchableOpacity onPress={() => setVersions((cur) => cur.filter((_, j) => j !== i))} hitSlop={HIT_SLOP}><Text style={s.muted}>Remove</Text></TouchableOpacity>
                  </View>
                  <TextInput style={[s.input, { minHeight: rs(80) }]} value={v.title} onChangeText={(t) => setVersion(i, { title: t })} maxLength={900} multiline
                    textAlignVertical="top" placeholder="Blank = same as your first version" placeholderTextColor={T.textMuted} />
                  <TouchableOpacity style={s.ghostBtn} onPress={async () => { const a = await pickMedia(); if (a) setVersion(i, { media: a }); }} activeOpacity={0.85}>
                    <Text style={s.ghostText}>{v.media ? `${v.media.type === 'video' ? 'Video' : 'Photo'} picked · change` : 'Different photo or video (optional)'}</Text>
                  </TouchableOpacity>
                </View>
              ))}
              {versions.length < maxExtra ? (
                <TouchableOpacity style={s.ghostBtn} onPress={() => setVersions((cur) => [...cur, { title: '', media: null }])} activeOpacity={0.85}>
                  <Text style={s.ghostText}>Add version {'BC'[versions.length]} to test</Text>
                </TouchableOpacity>
              ) : null}
              {versions.length ? <Text style={s.muted}>Each version starts with an even chance. The one people tap more gets shown more.</Text> : null}
            </>
          ) : null}

          {step === 2 ? (
            <>
              <Text style={s.h}>Who sees it</Text>
              <Text style={s.muted}>Leave anything empty to reach everyone.</Text>
              <AdTargeting value={targeting} onChange={setTargeting} interests={rules?.interests || []} extra={extra} onEstimate={setEstimate}>
                <View style={{ gap: rp(8) }}>
                  <Text style={s.label}>Gender</Text>
                  <View style={s.chips}>
                    {GENDERS.map((g) => (
                      <Chip key={g.id} on={genders.includes(g.id)} label={g.label}
                        onPress={() => setGenders((cur) => (cur.includes(g.id) ? cur.filter((x) => x !== g.id) : [...cur, g.id]))} />
                    ))}
                  </View>
                  <Text style={s.label}>Age</Text>
                  <View style={s.row}>
                    <TextInput style={[s.input, { flex: 1 }]} value={ageMin} onChangeText={(v) => setAgeMin(v.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" placeholder="From 18" placeholderTextColor={T.textMuted} />
                    <TextInput style={[s.input, { flex: 1 }]} value={ageMax} onChangeText={(v) => setAgeMax(v.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" placeholder="To any" placeholderTextColor={T.textMuted} />
                  </View>
                  <Text style={s.label}>Audiences</Text>
                  {AUDIENCES.map((a) => (
                    <TouchableOpacity key={a.id} style={[s.toggle, has(a.id) && s.toggleOn]} activeOpacity={0.85}
                      accessibilityRole="checkbox" accessibilityState={{ checked: has(a.id) }}
                      onPress={() => setAudiences((cur) => (cur.includes(a.id) ? cur.filter((x) => x !== a.id) : [...cur, a.id]))}>
                      <View style={[s.box, has(a.id) && s.boxOn]}>{has(a.id) ? <Check size={rs(12)} color="#fff" strokeWidth={3} /> : null}</View>
                      <View style={{ flex: 1 }}>
                        <Text style={s.toggleTitle}>{a.label}</Text>
                        <Text style={s.toggleHint}>{a.hint}</Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </View>
              </AdTargeting>
            </>
          ) : null}

          {step === 3 ? (
            <>
              <Text style={s.h}>Goal and budget</Text>
              <Text style={s.label}>Goal</Text>
              <View style={s.chips}>
                <Chip on={goal === 'reach'} label="Reach the most people" onPress={() => setGoal('reach')} />
                <Chip on={goal === 'taps'} label="Get the most taps" onPress={() => setGoal('taps')} />
              </View>
              <Text style={s.label}>Budget</Text>
              <View style={s.chips}>{BUDGETS.map((b) => <Chip key={b} on={budget === b} label={`${b} coins`} onPress={() => setBudget(b)} />)}</View>
              <Text style={s.est}>About <Text style={{ color: T.primary }}>{views.toLocaleString()}</Text> views</Text>
              <Text style={s.muted}>
                {rate} coins per 1,000 views{extraPct ? ` (targeting adds ${extraPct}%)` : ''}. You pay only for views you get; whatever is left comes back when you stop the ad.
              </Text>
              <Text style={s.label}>Daily limit (optional)</Text>
              <TextInput style={s.input} value={daily} onChangeText={(v) => setDaily(v.replace(/\D/g, ''))} keyboardType="number-pad" placeholder="Coins per day" placeholderTextColor={T.textMuted} />
            </>
          ) : null}

          {step === 4 ? (
            <>
              <Text style={s.h}>Review</Text>
              {business || media ? (
                <AdPreview ad={{
                  title, cta, media_url: media?.uri, media_type: media?.type === 'video' ? 'video' : 'image',
                  advertiser_name: business ? brand : me?.anonymous_name, advertiser_avatar: business ? logo?.uri : me?.avatar_url,
                }} />
              ) : null}
              {[
                ['Promoting', business ? `${brand.trim()} · ${site.trim()}` : target === 'room' ? 'Your Room' : (selected?.confession || 'Your drop').slice(0, 80)],
                ['Says', title],
                ...(versions.length ? [['Versions', `${versions.length + 1}, the stronger one shows more`]] : []),
                ['Button', cta],
                ['Where', where.length ? where.join(', ') : 'Everywhere'],
                ['Interests', targeting.interests.length ? targeting.interests.map(label).join(', ') : 'Any'],
                ['When', hoursLabel(targeting.hoursStart, targeting.hoursEnd)],
                ['Audience', [genders.length ? genders.map((g) => GENDERS.find((x) => x.id === g)?.label).join(', ') : 'Everyone', ageMin || ageMax ? `${ageMin || 18}–${ageMax || 'any'}` : '', ...AUDIENCES.filter((a) => has(a.id)).map((a) => a.label)].filter(Boolean).join(' · ')],
                ['Goal', goal === 'taps' ? 'Most taps' : 'Most people'],
                ['Budget', `${budget} coins · about ${views.toLocaleString()} views${daily ? ` · up to ${daily} a day` : ''}`],
                ['Your coins', String(balance)],
              ].map(([k, v]) => (
                <View key={k} style={s.reviewRow}><Text style={s.reviewKey}>{k}</Text><Text style={s.reviewVal}>{v}</Text></View>
              ))}
              <Text style={s.muted}>We review every ad before it runs. Rejected, every coin comes back.</Text>
              {needCoins ? (
                <TouchableOpacity style={s.ghostBtn} onPress={() => navigation.navigate('Coins')}><Text style={s.ghostText}>Get coins</Text></TouchableOpacity>
              ) : null}
            </>
          ) : null}
        </ScrollView>
        <View style={s.foot}>
          {step < STEPS.length - 1 ? (
            <TouchableOpacity style={s.primary} onPress={next} activeOpacity={0.85}><Text style={s.primaryText}>Next</Text></TouchableOpacity>
          ) : (
            <TouchableOpacity style={s.primary} onPress={submit} disabled={busy} activeOpacity={0.85}>
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryText}>Send for review · {budget} coins</Text>}
            </TouchableOpacity>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: SPACING.md, paddingVertical: rp(12) },
  headerTitle: { color: T.text, fontSize: FONT.md, fontWeight: '700', fontFamily: 'PlayfairDisplay-Bold' },
  steps: { flexDirection: 'row', gap: rp(4), paddingHorizontal: SPACING.md },
  step: { flex: 1, paddingBottom: rp(6), borderBottomWidth: 3, borderBottomColor: T.border, alignItems: 'center' },
  stepDone: { borderBottomColor: 'rgba(255,99,74,0.45)' },
  stepOn: { borderBottomColor: T.primary },
  stepText: { color: T.textSecondary, fontSize: rf(10), fontWeight: '700' },
  body: { padding: SPACING.md, gap: rp(12), paddingBottom: rs(40) },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: SPACING.lg, gap: rp(8) },
  h: { color: T.text, fontSize: rf(18), fontWeight: '800' },
  label: { color: T.textSecondary, fontSize: rf(12), fontWeight: '700', marginTop: rp(4) },
  muted: { color: T.textSecondary, fontSize: FONT.sm, lineHeight: rf(19) },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: rp(8) },
  chip: { paddingHorizontal: rp(14), paddingVertical: rp(9), borderRadius: RADIUS.full, borderWidth: 1, borderColor: T.border, backgroundColor: T.surface },
  chipOn: { borderColor: T.primary, backgroundColor: 'rgba(255,99,74,0.12)' },
  chipText: { color: T.textSecondary, fontSize: FONT.sm, fontWeight: '700' },
  chipTextOn: { color: T.primary },
  option: { padding: rp(12), borderRadius: RADIUS.md, borderWidth: 1, borderColor: T.border, backgroundColor: T.surface },
  optionOn: { borderColor: T.primary, backgroundColor: 'rgba(255,99,74,0.08)' },
  optionText: { color: T.text, fontSize: FONT.sm },
  input: { color: T.text, fontSize: FONT.sm, borderWidth: 1, borderColor: T.border, borderRadius: RADIUS.md, paddingHorizontal: rp(12), paddingVertical: rp(10), backgroundColor: T.surface },
  row: { flexDirection: 'row', gap: rp(10) },
  ghostBtn: { paddingVertical: rp(12), borderRadius: RADIUS.md, borderWidth: 1, borderColor: T.border, alignItems: 'center', backgroundColor: T.surface },
  ghostText: { color: T.text, fontSize: FONT.sm, fontWeight: '700' },
  preview: { width: '100%', height: rs(200), borderRadius: RADIUS.md },
  logoBtn: { flexDirection: 'row', alignItems: 'center', gap: rp(12), paddingVertical: rp(6) },
  logo: { width: rs(48), height: rs(48), borderRadius: rs(24) },
  logoEmpty: { borderWidth: 1, borderStyle: 'dashed', borderColor: T.border },
  version: { gap: rp(8), padding: rp(12), borderRadius: RADIUS.md, borderWidth: 1, borderStyle: 'dashed', borderColor: T.border },
  versionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  versionTitle: { color: T.text, fontSize: FONT.sm, fontWeight: '800' },
  toggle: { flexDirection: 'row', alignItems: 'flex-start', gap: rp(10), padding: rp(12), borderRadius: RADIUS.md, borderWidth: 1, borderColor: T.border, backgroundColor: T.surface },
  toggleOn: { borderColor: T.primary, backgroundColor: 'rgba(255,99,74,0.08)' },
  box: { width: rs(20), height: rs(20), borderRadius: rs(6), borderWidth: 2, borderColor: T.border, alignItems: 'center', justifyContent: 'center', marginTop: rp(1) },
  boxOn: { borderColor: T.primary, backgroundColor: T.primary },
  toggleTitle: { color: T.text, fontSize: FONT.sm, fontWeight: '700' },
  toggleHint: { color: T.textMuted, fontSize: rf(11.5), marginTop: rp(2) },
  est: { color: T.text, fontSize: rf(18), fontWeight: '800' },
  reviewRow: { flexDirection: 'row', gap: rp(12), paddingVertical: rp(8), borderBottomWidth: 1, borderBottomColor: T.border },
  reviewKey: { width: rs(90), color: T.textSecondary, fontSize: FONT.sm },
  reviewVal: { flex: 1, color: T.text, fontSize: FONT.sm },
  foot: { padding: SPACING.md },
  primary: { height: rs(50), borderRadius: RADIUS.full, backgroundColor: T.primary, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#fff', fontSize: FONT.md, fontWeight: '800' },
});
