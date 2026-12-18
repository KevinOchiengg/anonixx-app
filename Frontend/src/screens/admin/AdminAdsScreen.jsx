/** Ads (super admin): every Anonixx ad and affiliate offer as a card (preview, edit, pause, sales,
 * delete), filtered by state, and an editor with a live preview. New ads are made in the Post Studio.
 * Same as Web/app/admin/ads. */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, Image, KeyboardAvoidingView, Linking, Modal, Platform, ScrollView, StyleSheet, Text, TextInput,
  TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { Coins, ExternalLink, Eye, Megaphone, Pause, Pencil, Play, Plus, Quote, Trash2, X } from 'lucide-react-native';
import { useToast } from '../../components/ui/Toast';
import AdPreview from '../../components/admin/AdPreview';
import AdResults from '../../components/ads/AdResults';
import AdTargeting, { hoursLabel, targetingBody, targetingFrom } from '../../components/ads/AdTargeting';
import { confirm, prompt } from '../../utils/confirm';
import { uploadToR2 } from '../../utils/upload';
import { rf, rp, rs, FONT, RADIUS } from '../../utils/responsive';
import T from '../../utils/theme';
import { apiFetch, AdminHeader, a } from './adminShared';
import { validLink } from './studio/model';

const LOGO = require('../../../assets/icon.png');
const TABS = [['all', 'All'], ['running', 'Running'], ['paused', 'Paused'], ['ended', 'Ended']];
const LABEL = { running: 'Running', paused: 'Paused', ended: 'Ended' };
const TONE = { running: '#10B981', paused: '#F59E0B', ended: '#EF4444' };

const stateOf = (ad) => (ad.ended ? 'ended' : ad.active ? 'running' : 'paused');
const money = (n, cur = 'USD') => `${cur} ${Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
const fmt = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');

const draftOf = (ad) => ({
  title: ad?.title || '', advertiser_name: ad?.advertiser_name || '', link_url: ad?.link_url || '', cta: ad?.cta || '',
  shop: ad?.shop || (ad?.ad_type === 'affiliate' ? ad.advertiser_name || '' : ''), price: ad?.price != null ? String(ad.price) : '',
  targeting: targetingFrom(ad), days: '', noEnd: !ad?.expires_at,
  web: !ad?.platforms?.length || ad.platforms.includes('web'), app: !ad?.platforms?.length || ad.platforms.includes('app'),
  adult: !!ad?.adult, media_url: ad?.media_url || null, media_type: ad?.media_type || 'image', logo: ad?.advertiser_avatar || null,
});

const Chip = ({ on, label, onPress }) => (
  <TouchableOpacity onPress={onPress} style={[s.chip, on && s.chipOn]} activeOpacity={0.8}>
    <Text style={[s.chipText, on && s.chipTextOn]}>{label}</Text>
  </TouchableOpacity>
);

const Field = ({ label, hint, ...props }) => (
  <View style={s.field}>
    <Text style={s.fieldLabel}>{label}{hint ? <Text style={s.hint}>  ·  {hint}</Text> : null}</Text>
    <TextInput style={[s.input, props.multiline && { minHeight: rs(76) }]} placeholderTextColor={T.textMuted} textAlignVertical="top" {...props} />
  </View>
);

const Section = ({ title, children }) => (
  <View style={s.section}>
    <Text style={s.sectionTitle}>{title}</Text>
    {children}
  </View>
);

async function pickFrom(kinds) {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return null;
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: kinds, quality: 0.85 });
  return !r.canceled && r.assets?.[0] ? r.assets[0] : null;
}

function Editor({ ad, interests, onClose, onSaved }) {
  const { showToast } = useToast();
  const affiliate = ad.ad_type === 'affiliate';
  const [f, setF] = useState(() => draftOf(ad));
  const [media, setMedia] = useState(null);
  const [logo, setLogo] = useState(null);
  const [busy, setBusy] = useState('');
  const set = (k, v) => setF((cur) => ({ ...cur, [k]: v }));
  const mediaType = media ? (media.type === 'video' ? 'video' : 'image') : f.media_type;

  const save = async () => {
    if (!f.title.trim() || !f.link_url.trim()) { showToast({ type: 'warning', message: 'Add the caption and the link.' }); return; }
    if (!f.web && !f.app) { showToast({ type: 'warning', message: 'Pick the website, the app, or both.' }); return; }
    try {
      let media_url = f.media_url;
      let advertiser_avatar = f.logo;
      if (media) {
        setBusy('Uploading media…');
        media_url = await uploadToR2(media.uri, mediaType, mediaType === 'video' ? 'video/mp4' : 'image/jpeg');
      }
      if (logo) {
        setBusy('Uploading logo…');
        advertiser_avatar = await uploadToR2(logo.uri, 'image', 'image/jpeg');
      }
      setBusy('Saving…');
      const days = parseInt(f.days, 10);
      const body = {
        title: f.title, link_url: f.link_url.trim(), cta: f.cta || null, adult: f.adult, media_url, media_type: mediaType,
        ...(affiliate
          ? { shop: f.shop.trim(), price: Number(f.price) > 0 ? Number(f.price) : null, advertiser_name: null }
          : { advertiser_name: f.advertiser_name || null, advertiser_avatar }),
        platforms: [f.web && 'web', f.app && 'app'].filter(Boolean),
        ...targetingBody(f.targeting),
      };
      // Ends: N days from now, none, or (editing, left blank) unchanged.
      if (days > 0) body.ends_at = new Date(Date.now() + days * 86400000).toISOString();
      else if (f.noEnd) body.ends_at = null;
      const { ok, data } = await apiFetch(`/ads/admin/${ad.id}`, { method: 'PATCH', body });
      if (!ok) throw new Error(data?.detail || 'Could not save the ad.');
      showToast({ type: 'success', message: 'Ad updated.' });
      onSaved();
    } catch (e) {
      showToast({ type: 'error', message: e.message || 'Could not save the ad.' });
    } finally {
      setBusy('');
    }
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <View style={s.editorBack}>
      <SafeAreaView style={s.editor} edges={['top', 'bottom']}>
        <View style={s.editorHead}>
          <TouchableOpacity onPress={onClose} hitSlop={12} accessibilityLabel="Close"><X size={rs(22)} color={T.text} /></TouchableOpacity>
          <Text style={s.editorTitle}>Edit ad</Text>
          <TouchableOpacity style={[s.saveBtn, busy && { opacity: 0.6 }]} onPress={save} disabled={!!busy} activeOpacity={0.85}>
            {busy ? <ActivityIndicator size="small" color="#fff" /> : <Text style={s.saveText}>Save</Text>}
          </TouchableOpacity>
        </View>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={s.editorBody} keyboardShouldPersistTaps="handled">
            <AdPreview ad={{
              ...f, advertiser_name: affiliate ? null : f.advertiser_name, advertiser_avatar: affiliate ? null : logo?.uri || f.logo,
              media_url: media?.uri || f.media_url, media_type: mediaType, price: Number(f.price) > 0 ? Number(f.price) : null, currency: ad.currency,
            }} />
            {busy ? <Text style={s.busy}>{busy}</Text> : null}

            <Section title="Media">
              <TouchableOpacity style={s.drop} onPress={async () => { const m = await pickFrom(['images', 'videos']); if (m) setMedia(m); }} activeOpacity={0.85}>
                <Text style={s.dropText}>{media || f.media_url ? 'Replace photo or video' : 'Choose a photo or video'}</Text>
                <Text style={s.hint}>Portrait (9:16) fills the screen best.</Text>
              </TouchableOpacity>
            </Section>

            {affiliate ? (
              <Section title="Shop">
                <Field label="Name" value={f.shop} onChangeText={(v) => set('shop', v)} maxLength={30} placeholder="e.g. Jumia" />
                <Field label="Price" hint={ad.currency || 'USD'} value={f.price} onChangeText={(v) => set('price', v.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" placeholder="Optional" />
              </Section>
            ) : <Section title="Advertiser">
              <View style={s.row}>
                <TouchableOpacity onPress={async () => { const m = await pickFrom(['images']); if (m) setLogo(m); }} style={s.logoPick} activeOpacity={0.85}>
                  <Image source={logo?.uri || f.logo ? { uri: logo?.uri || f.logo } : LOGO} style={s.logo} />
                  <Text style={s.hint}>Logo</Text>
                </TouchableOpacity>
                <View style={{ flex: 1 }}>
                  <Field label="Name" value={f.advertiser_name} onChangeText={(v) => set('advertiser_name', v)} maxLength={40} placeholder="Anonixx" />
                </View>
              </View>
            </Section>}

            <Section title="Message">
              <Field label="Caption" hint="first line is the headline" value={f.title} onChangeText={(v) => set('title', v)} maxLength={900} multiline />
              <Field label="Link" value={f.link_url} onChangeText={(v) => set('link_url', v)} autoCapitalize="none" keyboardType="url" placeholder="https://…" />
              <TouchableOpacity style={[s.chip, s.test, !validLink(f.link_url) && { opacity: 0.45 }]} disabled={!validLink(f.link_url)}
                onPress={() => Linking.openURL(f.link_url.trim()).catch(() => {})} accessibilityRole="link">
                <ExternalLink size={rs(14)} color={T.text} /><Text style={s.chipText}>Test link</Text>
              </TouchableOpacity>
              <Field label="Button" value={f.cta} onChangeText={(v) => set('cta', v)} maxLength={40} placeholder="Check it out" />
            </Section>

            <Section title="Audience">
              <View style={s.chips}>
                <Chip on={f.web} label="Website" onPress={() => set('web', !f.web)} />
                <Chip on={f.app} label="App" onPress={() => set('app', !f.app)} />
                <Chip on={f.adult} label="18+ only" onPress={() => set('adult', !f.adult)} />
              </View>
              <AdTargeting value={f.targeting} onChange={(t) => set('targeting', t)} interests={interests} />
            </Section>

            <Section title="Schedule">
              {ad?.expires_at && !f.noEnd ? <Text style={s.hint}>Ends {fmt(ad.expires_at)} now.</Text> : null}
              <Field label="Run for" hint="days from now" value={f.days} onChangeText={(v) => set('days', v.replace(/\D/g, ''))} keyboardType="number-pad" placeholder="Leave blank to keep" />
              <Chip on={f.noEnd} label="No end date" onPress={() => set('noEnd', !f.noEnd)} />
            </Section>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
      </View>
    </Modal>
  );
}

function AdCard({ ad, interests, busy, onPreview, onEdit, onToggle, onDelete, onEarning, onClaims }) {
  const state = stateOf(ad);
  const affiliate = ad.ad_type === 'affiliate';
  const [results, setResults] = useState(false);
  const where = [...(ad.countries || []), ...(ad.places || []).map((k) => ad.place_labels?.[k] || k)];
  const label = (id) => interests.find((i) => i.id === id)?.label || id;
  const targeting = [
    where.length ? where.join(', ') : 'Everywhere',
    ad.interests?.length ? ad.interests.map(label).join(', ') : '',
    ad.hours_start != null ? hoursLabel(ad.hours_start, ad.hours_end) : '',
    affiliate ? `Affiliate${ad.commission_pct ? ` · ${ad.commission_pct}%` : ''}` : '',
  ].filter(Boolean).join(' · ');
  const stats = [['views', ad.views], ['taps', ad.taps], ['tap rate', `${ad.tap_rate ?? 0}%`],
    ...(affiliate ? [['earned', money(ad.earned, ad.currency)], ['per 1k', money(ad.per_1000, ad.currency)]] : []),
    ['likes', ad.likes]];
  const thumb = ad.media_type === 'video' ? ad.cover_url : ad.media_url;
  return (
    <View style={s.card}>
      <TouchableOpacity style={s.thumb} onPress={onPreview} activeOpacity={0.85} accessibilityLabel="Preview">
        {thumb ? <Image source={{ uri: thumb }} style={StyleSheet.absoluteFill} /> : <Megaphone size={rs(22)} color={T.textMuted} />}
        <View style={s.thumbEye}><Eye size={rs(13)} color="#fff" /></View>
      </TouchableOpacity>
      <View style={s.cardMain}>
        <View style={s.cardTop}>
          <View style={s.who}>
            <Image source={!affiliate && ad.advertiser_avatar ? { uri: ad.advertiser_avatar } : LOGO} style={s.whoImg} />
            <Text style={s.whoName} numberOfLines={1}>{affiliate ? `Anonixx · ${ad.shop || ad.advertiser_name || 'Shop'}` : ad.advertiser_name || 'Anonixx'}</Text>
          </View>
          <Text style={[s.state, { color: TONE[state], backgroundColor: `${TONE[state]}22` }]}>{LABEL[state]}</Text>
        </View>
        <Text style={s.cap} numberOfLines={2}>{ad.title}</Text>
        {/^https?:\/\//.test(ad.link_url || '') ? (
          <Text style={s.link} numberOfLines={1} onPress={() => Linking.openURL(ad.link_url).catch(() => {})}>
            {ad.link_url.replace(/^https?:\/\/(www\.)?/, '')}
          </Text>
        ) : null}
        <Text style={s.meta} numberOfLines={1}>
          {(ad.platforms?.length ? ad.platforms : ['web', 'app']).map((p) => (p === 'web' ? 'Website' : 'App')).join(' · ')}
          {ad.adult ? ' · 18+, next to matching drops only' : ''}{ad.expires_at ? ` · ends ${fmt(ad.expires_at)}` : ''}
        </Text>
        <Text style={s.meta} numberOfLines={3}>{targeting}</Text>
        <View style={s.stats}>
          {stats.map(([k, v]) => (
            <View key={k} style={s.statBox}><Text style={s.statNum}>{v ?? 0}</Text><Text style={s.statKey}>{k}</Text></View>
          ))}
        </View>
        <View style={s.actions}>
          <IconBtn Icon={Pencil} label="Edit" onPress={onEdit} disabled={busy} />
          {affiliate ? <IconBtn Icon={Coins} label="Add sales" onPress={onEarning} disabled={busy} /> : null}
          {affiliate ? <IconBtn Icon={Quote} label={`Claims${ad.approved_claims?.length ? ` · ${ad.approved_claims.length}` : ''}`} onPress={onClaims} disabled={busy} /> : null}
          {state !== 'ended' ? <IconBtn Icon={ad.active ? Pause : Play} label={ad.active ? 'Pause' : 'Run'} onPress={onToggle} disabled={busy} /> : null}
          <IconBtn Icon={Eye} label={results ? 'Hide results' : 'Results'} onPress={() => setResults((v) => !v)} />
          <IconBtn Icon={Trash2} label="Delete" onPress={onDelete} disabled={busy} danger />
        </View>
        {results ? <AdResults path={`/ads/admin/${ad.id}/report`} /> : null}
      </View>
    </View>
  );
}

const IconBtn = ({ Icon, label, onPress, disabled, danger }) => (
  <TouchableOpacity style={[s.iconBtn, danger && s.iconBtnDanger]} onPress={onPress} disabled={disabled} activeOpacity={0.8}>
    <Icon size={rs(14)} color={danger ? '#fca5a5' : T.text} />
    <Text style={[s.iconBtnText, danger && { color: '#fca5a5' }]}>{label}</Text>
  </TouchableOpacity>
);

export default function AdminAdsScreen({ navigation }) {
  const { showToast } = useToast();
  const [ads, setAds] = useState(null);
  const [busy, setBusy] = useState(null);
  const [tab, setTab] = useState('all');
  const [editing, setEditing] = useState(null);
  const [preview, setPreview] = useState(null);
  const [interests, setInterests] = useState([]);
  useEffect(() => { apiFetch('/ads/admin/interests').then(({ ok, data }) => { if (ok) setInterests(data.interests || []); }).catch(() => {}); }, []);

  const load = useCallback(async () => {
    const { ok, data } = await apiFetch('/ads/admin/all');
    if (!ok) { showToast({ type: 'error', message: data?.detail || 'Could not load ads.' }); setAds([]); return; }
    setAds(data.ads || []);
  }, [showToast]);
  useEffect(() => { load(); }, [load]);

  const run = async (id, path, method, body) => {
    setBusy(id);
    const { ok, data } = await apiFetch(path, { method, body });
    setBusy(null);
    if (!ok) showToast({ type: 'error', message: data?.detail || 'That did not work.' });
    load();
  };

  const remove = async (ad) => {
    if (await confirm({ title: 'Delete this ad?', message: 'It leaves the feed, with its comments and numbers.', confirmLabel: 'Delete', tone: 'danger' })) {
      run(ad.id, `/ads/admin/${ad.id}`, 'DELETE');
    }
  };
  const addEarning = async (ad) => {
    const v = await prompt({
      title: `Sales from ${ad.advertiser_name || 'this offer'}`,
      message: `Commission the network reported, in ${ad.currency || 'USD'}. A negative amount corrects one.`,
      confirmLabel: 'Add',
      fields: [
        { name: 'amount', label: 'Amount', type: 'number', placeholder: '0.00' },
        { name: 'note', label: 'Note', placeholder: 'e.g. March payout' },
      ],
      validate: (f) => (Number.isFinite(Number(f.amount)) && Number(f.amount) !== 0 ? null : 'Enter an amount.'),
    });
    if (v) run(ad.id, `/ads/admin/${ad.id}/earnings`, 'POST', { amount: Number(v.amount), note: v.note || null });
  };

  // What AI captions may say about the offer: only the merchant's approved claims.
  const editClaims = async (ad) => {
    const v = await prompt({
      title: `What we may say about ${ad.advertiser_name || 'this offer'}`,
      message: 'AI captions use only these claims. Leave empty and it names the offer only.',
      confirmLabel: 'Save',
      fields: [
        { name: 'claims', label: 'Approved claims, separated by ;', placeholder: 'Made with lavender oil; Free delivery', initial: (ad.approved_claims || []).join('; '), maxLength: 1200 },
        { name: 'rules', label: 'Merchant rules (for you)', placeholder: 'e.g. No before/after claims', initial: ad.merchant_rules || '', maxLength: 1000 },
      ],
    });
    if (!v) return;
    const approved_claims = (v.claims || '').split(';').map((c) => c.trim()).filter(Boolean);
    run(ad.id, `/ads/admin/${ad.id}`, 'PATCH', { approved_claims, merchant_rules: v.rules || '' });
  };

  const counts = useMemo(() => {
    const c = { all: 0, running: 0, paused: 0, ended: 0 };
    for (const x of ads || []) { c.all += 1; c[stateOf(x)] += 1; }
    return c;
  }, [ads]);
  const shown = (ads || []).filter((x) => tab === 'all' || stateOf(x) === tab);

  return (
    <SafeAreaView style={a.safe} edges={['top']}>
      <AdminHeader
        title="Ads"
        onBack={() => navigation.goBack()}
        right={<TouchableOpacity onPress={() => navigation.navigate('Studio', { ad: true })} hitSlop={12} accessibilityLabel="New ad"><Plus size={rs(22)} color={T.primary} /></TouchableOpacity>}
      />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.tabs} style={{ flexGrow: 0 }}>
        {TABS.map(([k, label]) => <Chip key={k} on={tab === k} label={counts[k] ? `${label} · ${counts[k]}` : label} onPress={() => setTab(k)} />)}
      </ScrollView>
      <ScrollView contentContainerStyle={a.listContent}>
        {!ads ? <ActivityIndicator color={T.primary} style={{ marginTop: rs(20) }} /> : shown.length === 0 ? (
          <View style={s.empty}>
            <Megaphone size={rs(30)} color={T.textMuted} />
            <Text style={a.emptyText}>{tab === 'all' ? 'No ads yet.' : 'Nothing here.'}</Text>
            {tab === 'all' ? (
              <TouchableOpacity style={[a.btn, a.btnPrimary]} onPress={() => navigation.navigate('Studio', { ad: true })}><Text style={[a.btnText, { color: '#fff' }]}>Make your first ad</Text></TouchableOpacity>
            ) : null}
          </View>
        ) : shown.map((ad) => (
          <AdCard
            key={ad.id} ad={ad} interests={interests} busy={busy === ad.id}
            onPreview={() => setPreview(ad)} onEdit={() => setEditing(ad)} onDelete={() => remove(ad)}
            onToggle={() => run(ad.id, `/ads/admin/${ad.id}`, 'PATCH', { active: !ad.active })}
            onEarning={() => addEarning(ad)}
            onClaims={() => editClaims(ad)}
          />
        ))}
      </ScrollView>

      {ads && !editing ? (
        <TouchableOpacity style={s.fab} onPress={() => setEditing('new')} activeOpacity={0.9} accessibilityLabel="New ad">
          <Plus size={rs(18)} color="#fff" /><Text style={s.fabText}>New ad</Text>
        </TouchableOpacity>
      ) : null}

      {editing ? <Editor ad={editing} interests={interests} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} /> : null}

      <Modal visible={!!preview} transparent animationType="fade" onRequestClose={() => setPreview(null)}>
        <TouchableOpacity style={s.previewBack} activeOpacity={1} onPress={() => setPreview(null)}>
          {preview ? <AdPreview ad={preview.ad_type === 'affiliate' ? { ...preview, advertiser_name: null, advertiser_avatar: null } : preview} /> : null}
          {preview ? (
            <TouchableOpacity style={[a.btn, { marginTop: rp(14) }]} onPress={() => { setEditing(preview); setPreview(null); }}>
              <Text style={a.btnText}>Edit</Text>
            </TouchableOpacity>
          ) : null}
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  test: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  tabs: { paddingHorizontal: rp(14), paddingVertical: rp(10), gap: rp(8) },
  chip: { paddingHorizontal: rp(12), paddingVertical: rp(7), borderRadius: RADIUS.full, borderWidth: 1, borderColor: T.border, alignSelf: 'flex-start' },
  chipOn: { borderColor: T.primary, backgroundColor: 'rgba(255,99,74,0.12)' },
  chipText: { color: T.textSecondary, fontSize: FONT.xs, fontWeight: '700' },
  chipTextOn: { color: T.primary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: rp(8) },

  card: { flexDirection: 'row', gap: rp(12), padding: rp(10), borderRadius: RADIUS.md, backgroundColor: T.surface, borderWidth: 1, borderColor: T.border },
  thumb: { width: rs(72), aspectRatio: 9 / 16, borderRadius: rp(8), overflow: 'hidden', backgroundColor: T.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  thumbEye: { position: 'absolute', bottom: rp(5), right: rp(5), padding: rp(4), borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.55)' },
  cardMain: { flex: 1, minWidth: 0, gap: rp(6) },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: rp(8) },
  who: { flexDirection: 'row', alignItems: 'center', gap: rp(6), flex: 1, minWidth: 0 },
  whoImg: { width: rs(22), height: rs(22), borderRadius: rs(11) },
  whoName: { flex: 1, color: T.text, fontSize: FONT.sm, fontWeight: '800' },
  state: { fontSize: rf(10.5), fontWeight: '800', paddingHorizontal: rp(8), paddingVertical: rp(2), borderRadius: 999, overflow: 'hidden' },
  cap: { color: T.text, fontSize: FONT.sm, lineHeight: rf(18) },
  meta: { color: T.textMuted, fontSize: rf(11.5) },
  link: { color: T.primary, fontSize: rf(12), fontWeight: '700' },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: rp(6) },
  statBox: { paddingHorizontal: rp(8), paddingVertical: rp(5), borderRadius: rp(8), backgroundColor: T.surfaceAlt, minWidth: rs(56) },
  statNum: { color: T.text, fontSize: FONT.sm, fontWeight: '800' },
  statKey: { color: T.textMuted, fontSize: rf(10) },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: rp(6), marginTop: rp(2) },
  iconBtn: { flexDirection: 'row', alignItems: 'center', gap: rp(5), paddingHorizontal: rp(10), paddingVertical: rp(6), borderRadius: rp(8), borderWidth: 1, borderColor: T.border },
  iconBtnDanger: { borderColor: 'rgba(239,68,68,0.45)', backgroundColor: 'rgba(239,68,68,0.1)' },
  iconBtnText: { color: T.text, fontSize: rf(12), fontWeight: '700' },
  empty: { alignItems: 'center', gap: rp(10), paddingVertical: rs(40) },
  fab: {
    position: 'absolute', right: rp(16), bottom: rp(20), flexDirection: 'row', alignItems: 'center', gap: rp(6),
    paddingHorizontal: rp(16), paddingVertical: rp(12), borderRadius: 999, backgroundColor: T.primary,
    shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 6,
  },
  fabText: { color: '#fff', fontSize: FONT.sm, fontWeight: '800' },

  editorBack: { flex: 1, backgroundColor: T.background },
  editor: { flex: 1, backgroundColor: T.background },
  editorHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: rp(14), paddingVertical: rp(10), borderBottomWidth: 1, borderBottomColor: T.border },
  editorTitle: { color: T.text, fontSize: FONT.md, fontWeight: '800' },
  saveBtn: { minWidth: rs(76), alignItems: 'center', paddingHorizontal: rp(14), paddingVertical: rp(8), borderRadius: 999, backgroundColor: T.primary },
  saveText: { color: '#fff', fontSize: FONT.sm, fontWeight: '800' },
  editorBody: { padding: rp(16), gap: rp(18), paddingBottom: rs(60) },
  busy: { color: T.textSecondary, textAlign: 'center', fontSize: FONT.xs },
  section: { gap: rp(10) },
  sectionTitle: { color: T.textMuted, fontSize: rf(11.5), fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' },
  field: { gap: rp(4) },
  fieldLabel: { color: T.textSecondary, fontSize: FONT.xs, fontWeight: '700' },
  hint: { color: T.textMuted, fontSize: rf(11.5), fontWeight: '400' },
  input: { color: T.text, fontSize: FONT.sm, borderWidth: 1, borderColor: T.border, borderRadius: RADIUS.md, paddingHorizontal: rp(12), paddingVertical: rp(10), backgroundColor: T.surface },
  drop: { alignItems: 'center', gap: rp(4), paddingVertical: rp(18), borderRadius: RADIUS.md, borderWidth: 1.5, borderStyle: 'dashed', borderColor: T.border },
  dropText: { color: T.text, fontSize: FONT.sm, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: rp(12) },
  logoPick: { alignItems: 'center', gap: rp(4) },
  logo: { width: rs(52), height: rs(52), borderRadius: rs(26), borderWidth: 1.5, borderColor: T.border },

  previewBack: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.7)' },
});
