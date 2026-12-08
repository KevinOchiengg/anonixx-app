/** Where (countries, counties/states, cities), interests and time of day for an ad, with a live
 * estimate of how many people match. Used by the Ads Manager and the admin ad editor.
 * Web twin: Web/components/ads/AdTargeting.tsx. Backend: /places and /estimate under `base`. */
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Minus, Plus, X } from 'lucide-react-native';
import { rs, rf, rp, FONT, RADIUS } from '../../utils/responsive';
import { adsCall } from '../../utils/adsApi';
import T from '../../utils/theme';

export const EMPTY_TARGETING = { countries: [], places: [], placeLabels: {}, interests: [], hoursStart: null, hoursEnd: null };

export const HOUR_PRESETS = [
  { label: 'Any time', start: null, end: null },
  { label: 'Daytime', start: 9, end: 18 },
  { label: 'Evenings', start: 18, end: 0 },
  { label: 'Late night', start: 21, end: 3 },
];

export const fmtHour = (h) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;

export function hoursLabel(start, end) {
  if (start == null || end == null || start === end) return 'Any time';
  return `${fmtHour(start)}–${fmtHour(end)}`;
}

export const targetingFrom = (ad) => ({
  countries: ad?.countries || [], places: ad?.places || [], placeLabels: ad?.place_labels || {},
  interests: ad?.interests || [], hoursStart: ad?.hours_start ?? null, hoursEnd: ad?.hours_end ?? null,
});

export const targetingBody = (t) => ({
  countries: t.countries, places: t.places, interests: t.interests, hours_start: t.hoursStart, hours_end: t.hoursEnd,
});

const Chip = ({ on, label, sub, badge, onPress }) => (
  <TouchableOpacity onPress={onPress} style={[s.chip, on && s.chipOn]} activeOpacity={0.8}>
    <Text style={[s.chipText, on && s.chipTextOn]}>
      {label}{sub ? <Text style={s.chipSub}> {sub}</Text> : null}{badge ? <Text style={s.badge}> {badge}</Text> : null}
    </Text>
  </TouchableOpacity>
);

function HourStepper({ label, value, onChange }) {
  return (
    <View style={s.stepper}>
      <Text style={s.stepLabel}>{label}</Text>
      <View style={s.stepRow}>
        <TouchableOpacity style={s.stepBtn} onPress={() => onChange((value + 23) % 24)} accessibilityLabel={`${label} earlier`}><Minus size={rs(16)} color={T.text} /></TouchableOpacity>
        <Text style={s.stepVal}>{fmtHour(value)}</Text>
        <TouchableOpacity style={s.stepBtn} onPress={() => onChange((value + 1) % 24)} accessibilityLabel={`${label} later`}><Plus size={rs(16)} color={T.text} /></TouchableOpacity>
      </View>
    </View>
  );
}

export default function AdTargeting({ value, onChange, interests, extra, onEstimate, children, base = '/ads' }) {
  const [q, setQ] = useState('');
  const [focused, setFocused] = useState(false);
  const [hits, setHits] = useState([]);
  const [est, setEst] = useState(null);
  const preset = HOUR_PRESETS.findIndex((p) => p.start === value.hoursStart && p.end === value.hoursEnd);
  const [custom, setCustom] = useState(preset < 0);

  useEffect(() => {
    if (!focused) return undefined;
    const t = setTimeout(() => {
      adsCall(`${base}/places?q=${encodeURIComponent(q.trim())}`).then((r) => setHits(r.places || [])).catch(() => setHits([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q, focused]);

  const extraKey = JSON.stringify(extra || {});
  useEffect(() => {
    const t = setTimeout(() => {
      adsCall(`${base}/estimate`, { body: { countries: value.countries, places: value.places, interests: value.interests, ...(extra || {}) } })
        .then((r) => { setEst(r); onEstimate?.(r); })
        .catch(() => { setEst(null); onEstimate?.(null); });
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- extra is compared by value
  }, [value.countries, value.places, value.interests, extraKey]);

  const add = (p) => {
    if (p.kind === 'country') {
      if (!value.countries.includes(p.key)) onChange({ ...value, countries: [...value.countries, p.key] });
    } else if (!value.places.includes(p.key)) {
      onChange({ ...value, places: [...value.places, p.key], placeLabels: { ...value.placeLabels, [p.key]: p.sub ? `${p.label}, ${p.sub}` : p.label } });
    }
    setQ('');
  };
  const chosen = new Set([...value.countries, ...value.places]);
  const toggleInterest = (id) => onChange({ ...value, interests: value.interests.includes(id) ? value.interests.filter((x) => x !== id) : [...value.interests, id] });
  const setHours = (start, end) => onChange({ ...value, hoursStart: start, hoursEnd: end });
  const shown = focused ? hits.filter((h) => !chosen.has(h.key)).slice(0, 8) : [];

  return (
    <View style={s.wrap}>
      <View style={s.block}>
        <Text style={s.label}>Where</Text>
        {value.countries.length + value.places.length ? (
          <View style={s.tags}>
            {value.countries.map((c) => (
              <TouchableOpacity key={c} style={s.tag} onPress={() => onChange({ ...value, countries: value.countries.filter((x) => x !== c) })} accessibilityLabel={`Remove ${c}`}>
                <Text style={s.tagText}>{c}</Text><X size={rs(14)} color={T.primary} />
              </TouchableOpacity>
            ))}
            {value.places.map((k) => (
              <TouchableOpacity key={k} style={s.tag} onPress={() => onChange({ ...value, places: value.places.filter((x) => x !== k) })} accessibilityLabel="Remove place">
                <Text style={s.tagText} numberOfLines={1}>{value.placeLabels[k] || k}</Text><X size={rs(14)} color={T.primary} />
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
        <TextInput
          style={s.input} value={q} onChangeText={setQ} onFocus={() => setFocused(true)} onBlur={() => setTimeout(() => setFocused(false), 200)}
          placeholder="Everywhere, or search a country, county, state or city" placeholderTextColor={T.textMuted} autoCorrect={false}
        />
        {shown.length ? (
          <View style={s.hits}>
            {shown.map((h) => (
              <TouchableOpacity key={`${h.kind}-${h.key}`} style={s.hit} onPress={() => add(h)} activeOpacity={0.7}>
                <View style={{ flex: 1 }}>
                  <Text style={s.hitLabel} numberOfLines={1}>{h.label}</Text>
                  {h.sub ? <Text style={s.hitSub} numberOfLines={1}>{h.sub}</Text> : null}
                </View>
                <Text style={s.hitMeta}>{h.people ? `${h.people.toLocaleString()} people` : h.kind}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
      </View>

      <View style={s.block}>
        <Text style={s.label}>Interests</Text>
        <View style={s.chips}>
          {interests.map((i) => <Chip key={i.id} on={value.interests.includes(i.id)} label={i.label} badge={i.adult ? '18+' : null} onPress={() => toggleInterest(i.id)} />)}
        </View>
        <Text style={s.hint}>Reaches people who engage with these. Any 18+ interest makes the ad 18+ only.</Text>
      </View>

      <View style={s.block}>
        <Text style={s.label}>Time of day</Text>
        <View style={s.chips}>
          {HOUR_PRESETS.map((p, i) => (
            <Chip key={p.label} on={!custom && preset === i} label={p.label} sub={p.start != null ? hoursLabel(p.start, p.end) : null}
              onPress={() => { setCustom(false); setHours(p.start, p.end); }} />
          ))}
          <Chip on={custom} label="Custom" onPress={() => { setCustom(true); if (value.hoursStart == null) setHours(20, 2); }} />
        </View>
        {custom ? (
          <View style={s.hours}>
            <HourStepper label="From" value={value.hoursStart ?? 20} onChange={(h) => setHours(h, value.hoursEnd ?? 2)} />
            <HourStepper label="To" value={value.hoursEnd ?? 2} onChange={(h) => setHours(value.hoursStart ?? 20, h)} />
          </View>
        ) : null}
        <Text style={s.hint}>In each viewer's own time.</Text>
      </View>

      {children}

      <View style={[s.est, est?.too_narrow && s.estNarrow]}>
        <Text style={[s.estText, est?.too_narrow && { color: '#ff8a80' }]}>
          {!est ? 'Counting people…' : est.too_narrow ? 'Too narrow. Add more places or interests.' : (
            <>≈ <Text style={{ color: T.primary, fontWeight: '800' }}>{(est.people || 0).toLocaleString()}</Text> people match</>
          )}
        </Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: rp(16) },
  block: { gap: rp(8) },
  label: { color: T.textSecondary, fontSize: rf(12), fontWeight: '700' },
  hint: { color: T.textMuted, fontSize: rf(11.5), lineHeight: rf(16) },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: rp(8) },
  chip: { paddingHorizontal: rp(14), paddingVertical: rp(9), borderRadius: RADIUS.full, borderWidth: 1, borderColor: T.border, backgroundColor: T.surface },
  chipOn: { borderColor: T.primary, backgroundColor: 'rgba(255,99,74,0.12)' },
  chipText: { color: T.textSecondary, fontSize: FONT.sm, fontWeight: '700' },
  chipTextOn: { color: T.primary },
  chipSub: { fontWeight: '500', fontSize: rf(11) },
  badge: { color: T.primary, fontSize: rf(10), fontWeight: '800' },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: rp(6) },
  tag: { flexDirection: 'row', alignItems: 'center', gap: rp(4), maxWidth: '100%', paddingLeft: rp(12), paddingRight: rp(8), paddingVertical: rp(6), borderRadius: RADIUS.full, backgroundColor: 'rgba(255,99,74,0.12)' },
  tagText: { flexShrink: 1, color: T.primary, fontSize: FONT.xs, fontWeight: '700' },
  input: { color: T.text, fontSize: FONT.sm, borderWidth: 1, borderColor: T.border, borderRadius: RADIUS.md, paddingHorizontal: rp(12), paddingVertical: rp(10), backgroundColor: T.surface },
  hits: { borderRadius: RADIUS.md, borderWidth: 1, borderColor: T.border, backgroundColor: T.surface, overflow: 'hidden' },
  hit: { flexDirection: 'row', alignItems: 'center', gap: rp(10), paddingHorizontal: rp(12), paddingVertical: rp(10), borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: T.border },
  hitLabel: { color: T.text, fontSize: FONT.sm, fontWeight: '700' },
  hitSub: { color: T.textMuted, fontSize: rf(11.5) },
  hitMeta: { color: T.textMuted, fontSize: rf(11.5), textTransform: 'capitalize' },
  hours: { flexDirection: 'row', gap: rp(10) },
  stepper: { flex: 1, gap: rp(4) },
  stepLabel: { color: T.textMuted, fontSize: rf(11.5) },
  stepRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderColor: T.border, borderRadius: RADIUS.md, backgroundColor: T.surface, padding: rp(4) },
  stepBtn: { width: rs(36), height: rs(36), borderRadius: rs(18), alignItems: 'center', justifyContent: 'center', backgroundColor: T.surfaceAlt },
  stepVal: { color: T.text, fontSize: FONT.sm, fontWeight: '800' },
  est: { padding: rp(12), borderRadius: RADIUS.md, backgroundColor: T.surfaceAlt },
  estNarrow: { backgroundColor: 'rgba(255,59,48,0.12)' },
  estText: { color: T.text, fontSize: FONT.sm },
});
