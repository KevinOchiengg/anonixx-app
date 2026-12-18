/** The shop behind an affiliate post (web twin: components/admin/studio/OfferPanel.tsx). It runs as a
 * "Sponsored" ad from Anonixx after drops about what it's for. */
import React from 'react';
import { Linking, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { ExternalLink } from 'lucide-react-native';
import { rf, rs, SPACING, RADIUS, HIT_SLOP } from '../../../utils/responsive';
import T from '../../../utils/theme';
import { OFFER_CTAS, OFFER_RUNS, validLink } from './model';

const Chip = ({ label, on, onPress }) => (
  <TouchableOpacity style={[s.chip, on && s.chipOn]} onPress={onPress} hitSlop={HIT_SLOP} accessibilityState={{ selected: !!on }}>
    <Text style={[s.chipText, on && s.chipTextOn]}>{label}</Text>
  </TouchableOpacity>
);

const runsUntil = (days) => (days ? new Date(Date.now() + days * 86400e3).toISOString() : '');
const daysOf = (until) => (until ? Math.round((new Date(until).getTime() - Date.now()) / 86400e3) : '');

export default function StudioOffer({ offer, meta, onChange }) {
  const put = (k, v) => onChange({ ...offer, [k]: v });
  const adultIds = new Set((meta?.interests || []).filter((i) => i.adult).map((i) => i.id));
  const forcedAdult = offer.interests.some((i) => adultIds.has(i));
  const toggle = (id) => {
    const interests = offer.interests.includes(id) ? offer.interests.filter((x) => x !== id) : [...offer.interests, id];
    onChange({ ...offer, interests, adult: offer.adult || adultIds.has(id) });
  };
  const days = daysOf(offer.until);
  const shop = offer.shop.trim();
  const linkOk = validLink(offer.link);

  return (
    <View style={s.card}>
      <Text style={s.label}>Shop</Text>
      <TextInput style={s.input} value={offer.shop} onChangeText={(v) => put('shop', v)} maxLength={30} placeholder="e.g. Jumia" placeholderTextColor={T.textMuted} />

      <Text style={s.label}>Price</Text>
      <View style={s.chips}>
        {(meta?.currencies || ['USD']).map((c) => <Chip key={c} label={c} on={offer.currency === c} onPress={() => put('currency', c)} />)}
      </View>
      <TextInput style={s.input} value={offer.price} onChangeText={(v) => put('price', v.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad"
        placeholder={`e.g. 2499 ${offer.currency}`} placeholderTextColor={T.textMuted} />

      <Text style={s.label}>Affiliate link</Text>
      <View style={s.row}>
        <TextInput style={[s.input, s.grow]} value={offer.link} onChangeText={(v) => put('link', v.trim())} placeholder="https://…" placeholderTextColor={T.textMuted}
          autoCapitalize="none" autoCorrect={false} keyboardType="url" />
        <TouchableOpacity style={[s.test, !linkOk && s.off]} disabled={!linkOk} onPress={() => Linking.openURL(offer.link.trim()).catch(() => {})}
          hitSlop={HIT_SLOP} accessibilityRole="link" accessibilityLabel="Test link">
          <ExternalLink size={15} color={T.text} />
          <Text style={s.testText}>Test link</Text>
        </TouchableOpacity>
      </View>

      <Text style={s.label}>Button</Text>
      <View style={s.chips}>
        <Chip label={shop ? `See it on ${shop}` : 'See it on <shop>'} on={!offer.cta} onPress={() => put('cta', '')} />
        {OFFER_CTAS.map((c) => <Chip key={c} label={c} on={offer.cta === c} onPress={() => put('cta', c)} />)}
      </View>

      <Text style={s.label}>Shows after drops about</Text>
      <View style={s.chips}>
        {(meta?.interests || []).map((i) => (
          <Chip key={i.id} label={`${i.label}${i.adult ? ' · 18+' : ''}`} on={offer.interests.includes(i.id)} onPress={() => toggle(i.id)} />
        ))}
      </View>
      <Text style={s.hint}>None picked: it can follow any calm drop.</Text>

      <View style={s.toggle}>
        <View style={s.grow}>
          <Text style={s.label}>18+ offer</Text>
          <Text style={s.hint}>Verified adults only, and only after a drop about it.</Text>
        </View>
        <Switch value={offer.adult || forcedAdult} disabled={forcedAdult} onValueChange={(v) => put('adult', v)}
          trackColor={{ true: T.primary, false: T.surfaceAlt }} thumbColor="#fff" />
      </View>

      <Text style={s.label}>Commission %</Text>
      <TextInput style={s.input} value={offer.commission} onChangeText={(v) => put('commission', v.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad"
        placeholder="Optional" placeholderTextColor={T.textMuted} />

      <Text style={s.label}>Runs</Text>
      <View style={s.chips}>
        {OFFER_RUNS.map(([d, l]) => <Chip key={l} label={l} on={d === '' ? !offer.until : days === d} onPress={() => put('until', runsUntil(d))} />)}
      </View>
      <Text style={s.hint}>Sales and commission are in {offer.currency}.</Text>
    </View>
  );
}

const s = StyleSheet.create({
  card: { padding: SPACING.md, borderRadius: RADIUS.lg, backgroundColor: T.surface, borderWidth: 1, borderColor: T.border, gap: SPACING.sm },
  label: { color: T.text, fontSize: rf(14), fontFamily: 'DMSans-Bold' },
  hint: { color: T.textSecondary, fontSize: rf(12), lineHeight: rf(17) },
  input: { color: T.text, fontSize: rf(15), padding: SPACING.sm, borderRadius: RADIUS.md, backgroundColor: T.surfaceAlt, borderWidth: 1, borderColor: T.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  grow: { flex: 1 },
  test: { flexDirection: 'row', alignItems: 'center', gap: 6, height: rs(44), paddingHorizontal: 12, borderRadius: 999, backgroundColor: T.surfaceAlt, borderWidth: 1, borderColor: T.border },
  testText: { color: T.text, fontSize: rf(13), fontFamily: 'DMSans-Bold' },
  off: { opacity: 0.45 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingVertical: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs },
  chip: { height: rs(32), paddingHorizontal: 12, borderRadius: 999, justifyContent: 'center', backgroundColor: T.surfaceAlt, borderWidth: 1, borderColor: T.border },
  chipOn: { backgroundColor: T.primaryDim, borderColor: T.primary },
  chipText: { color: T.text, fontSize: rf(13), fontFamily: 'DMSans-SemiBold' },
  chipTextOn: { color: T.primary },
});
