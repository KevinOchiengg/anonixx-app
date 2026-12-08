/** Post step: caption, cover frame, who sees it, pin or boost, paid, and when. */
import React, { useEffect, useState } from 'react';
import { Image, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Slider from '@react-native-community/slider';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { X } from 'lucide-react-native';
import { Overlay } from '../../../components/common/VideoOverlays';
import { filterTint, fmtTime, locate, showsAt } from '../../../utils/videoEdit';
import { rf, rs, SPACING, RADIUS, HIT_SLOP } from '../../../utils/responsive';
import T from '../../../utils/theme';
import SoundPanel from './SoundPanel';
import { MAX_TEXT, PAID_PREVIEW_SECONDS, PAID_PRICES, PROMO_HOURS, totalLength } from './model';

const presets = () => {
  const at = (d, h) => { const x = new Date(); x.setDate(x.getDate() + d); x.setHours(h, 0, 0, 0); return x; };
  const tonight = at(0, 21);
  return [
    ['In 1 hour', new Date(Date.now() + 3600e3)],
    ...(tonight.getTime() > Date.now() + 600e3 ? [['Tonight 9pm', tonight]] : []),
    ['Tomorrow 8pm', at(1, 20)],
    ['Tomorrow 10pm', at(1, 22)],
  ];
};

const Row = ({ label, hint, on, set }) => (
  <View style={s.toggle}>
    <View style={{ flex: 1 }}>
      <Text style={s.toggleLabel}>{label}</Text>
      <Text style={s.hint}>{hint}</Text>
    </View>
    <Switch value={on} onValueChange={set} trackColor={{ true: T.primary, false: T.surfaceAlt }} thumbColor="#fff" />
  </View>
);

const Chip = ({ label, on, onPress }) => (
  <TouchableOpacity style={[s.chip, on && s.chipOn]} onPress={onPress} hitSlop={HIT_SLOP}>
    <Text style={[s.chipText, on && s.chipTextOn]}>{label}</Text>
  </TouchableOpacity>
);

const PREVIEW_W = rs(190);
const PREVIEW_H = PREVIEW_W * (16 / 9);

// The drop as the feed will show it: the cover frame with its text, the first photo, or the card.
function Preview({ st }) {
  const [frame, setFrame] = useState(null);
  const total = totalLength(st.clips);
  const loc = st.format === 'video' && st.clips.length ? locate(st.clips, Math.min(st.coverAt, Math.max(0, total - 0.05))) : null;
  const clipMedia = loc ? st.media.find((m) => m.id === st.clips[loc.i].media) : null;
  const photo = st.format === 'photo' ? st.media.find((m) => m.id === st.photos[0]) : null;
  const tint = filterTint(st.filter);

  useEffect(() => {
    if (!clipMedia) return undefined;
    let gone = false;
    const t = setTimeout(() => {
      VideoThumbnails.getThumbnailAsync(clipMedia.url, { time: Math.round(loc.fileT * 1000), quality: 0.6 })
        .then(({ uri }) => { if (!gone) setFrame(uri); })
        .catch(() => {});
    }, 200);
    return () => { gone = true; clearTimeout(t); };
  }, [clipMedia?.url, loc?.fileT]); // eslint-disable-line react-hooks/exhaustive-deps

  const words = st.text.trim();
  return (
    <View style={s.preview}>
      {clipMedia ? (
        <>
          {frame ? <Image source={{ uri: frame }} style={StyleSheet.absoluteFill} resizeMode={clipMedia.w / clipMedia.h >= 0.7 ? 'contain' : 'cover'} /> : null}
          {tint ? <View style={[StyleSheet.absoluteFill, { backgroundColor: tint[0], opacity: tint[1] }]} /> : null}
          {st.layers.filter((l) => showsAt(l, st.coverAt)).map((l) => <Overlay key={l.id} o={l} width={PREVIEW_W} height={PREVIEW_H} />)}
        </>
      ) : photo ? (
        <Image source={{ uri: photo.url }} style={StyleSheet.absoluteFill} resizeMode="cover" />
      ) : (
        <View style={s.face}>
          <Text style={s.cardText} numberOfLines={12}>
            {words || (st.format === 'poll' ? st.question.trim() || 'Your question' : 'Your words show up here.')}
          </Text>
        </View>
      )}
    </View>
  );
}

export default function StudioPost({ s: st, set, isSuper, paid, onPaid, canPay, bestTimes }) {
  const put = (k, v) => set((x) => ({ ...x, [k]: v }));
  const total = totalLength(st.clips);
  const later = !!st.laterAt;

  return (
    <ScrollView contentContainerStyle={s.root} keyboardShouldPersistTaps="handled">
      <Preview st={st} />
      {st.format === 'poll' ? (
        <View style={s.card}>
          <TextInput style={s.input} value={st.question} onChangeText={(v) => put('question', v)} maxLength={140} placeholder="Ask something" placeholderTextColor={T.textMuted} />
          {st.options.map((o, i) => (
            <View key={i} style={s.optRow}>
              <Text style={s.optLetter}>{String.fromCharCode(65 + i)}</Text>
              <TextInput style={[s.input, { flex: 1 }]} value={o} maxLength={60} placeholder={`Option ${i + 1}`} placeholderTextColor={T.textMuted}
                onChangeText={(v) => put('options', st.options.map((x, j) => (j === i ? v : x)))} />
              {st.options.length > 2 ? (
                <TouchableOpacity onPress={() => put('options', st.options.filter((_, j) => j !== i))} hitSlop={HIT_SLOP} accessibilityLabel="Remove option">
                  <X size={rs(18)} color={T.textSecondary} strokeWidth={2} />
                </TouchableOpacity>
              ) : null}
            </View>
          ))}
          {st.options.length < 4 ? <Chip label="Add option" onPress={() => put('options', [...st.options, ''])} /> : null}
        </View>
      ) : null}

      <View style={s.card}>
        <TextInput
          style={[s.input, s.caption]}
          value={st.text}
          onChangeText={(v) => put('text', v)}
          maxLength={MAX_TEXT}
          multiline
          placeholder={st.format === 'text' ? "Say what people can't say out loud…" : st.format === 'poll' ? 'A line under it (optional)' : 'Write a caption…'}
          placeholderTextColor={T.textMuted}
        />
        <Text style={[s.count, MAX_TEXT - st.text.length <= 20 && { color: T.warn }]}>{MAX_TEXT - st.text.length}</Text>
      </View>

      {st.format === 'video' ? (
        <View style={s.card}>
          <Text style={s.label}>Cover at {fmtTime(st.coverAt)}</Text>
          <Slider minimumValue={0} maximumValue={Math.max(0.1, total - 0.1)} step={0.1} value={Math.min(st.coverAt, total)}
            minimumTrackTintColor={T.primary} maximumTrackTintColor={T.borderStrong} thumbTintColor={T.primary}
            onSlidingComplete={(v) => put('coverAt', v)} />
        </View>
      ) : null}

      {st.format === 'text' || st.format === 'poll' ? (
        <View style={s.card}>
          <Text style={s.label}>Sound</Text>
          <SoundPanel text={st.text} value={st.sound} onChange={(v) => put('sound', v)} />
        </View>
      ) : null}

      <View style={s.card}>
        <Row label="Share to Anonixx socials" hint="Eligible for our official accounts." on={st.share} set={(v) => put('share', v)} />
        <Row label="Mature" hint="Blurred until the viewer taps." on={st.mature} set={(v) => put('mature', v)} />
        {st.format === 'video' && !paid ? <Row label="Guests watch 9 seconds" hint="Then they sign up to keep watching." on={st.guestPreview} set={(v) => put('guestPreview', v)} /> : null}
      </View>

      {isSuper ? (
        <View style={s.card}>
          <Text style={s.label}>Pin or boost</Text>
          <View style={s.chips}>
            {[['', 'Off'], ['pin', 'Pin to top'], ['boost', 'Boost']].map(([k, l]) => <Chip key={k} label={l} on={st.promo === k} onPress={() => put('promo', k)} />)}
          </View>
          {st.promo ? (
            <View style={s.chips}>{PROMO_HOURS.map(([h, l]) => <Chip key={h} label={l} on={st.promoHours === h} onPress={() => put('promoHours', h)} />)}</View>
          ) : null}
          {canPay ? (
            <>
              <Text style={[s.label, { marginTop: SPACING.sm }]}>Paid</Text>
              <View style={s.chips}>
                <Chip label="Free" on={!paid} onPress={() => onPaid(0)} />
                {PAID_PRICES.map((p) => <Chip key={p} label={`${p} coins`} on={paid === p} onPress={() => onPaid(p)} />)}
              </View>
              {paid ? <Text style={s.hint}>The first {PAID_PREVIEW_SECONDS}s play clear, then it blurs until they pay {paid} coins.</Text> : null}
            </>
          ) : null}
        </View>
      ) : null}

      <View style={s.card}>
        <Text style={s.label}>When</Text>
        <View style={s.chips}>
          <Chip label="Now" on={!later} onPress={() => put('laterAt', '')} />
          {presets().map(([l, d]) => <Chip key={l} label={l} on={st.laterAt === d.toISOString()} onPress={() => put('laterAt', d.toISOString())} />)}
          {bestTimes.map((b) => {
            const d = new Date(b.at_utc);
            const l = `${d.toLocaleDateString(undefined, { weekday: 'short' })} ${d.toLocaleTimeString(undefined, { hour: 'numeric' })}`;
            return <Chip key={b.at_utc} label={l} on={st.laterAt === d.toISOString()} onPress={() => put('laterAt', d.toISOString())} />;
          })}
        </View>
        {later ? <Text style={s.hint}>Goes live {new Date(st.laterAt).toLocaleString(undefined, { weekday: 'long', hour: 'numeric', minute: '2-digit' })}.</Text> : null}
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  root: { padding: SPACING.md, gap: SPACING.md, paddingBottom: SPACING.xxl },
  preview: { alignSelf: 'center', width: PREVIEW_W, height: PREVIEW_H, borderRadius: RADIUS.lg, overflow: 'hidden', backgroundColor: '#000' },
  face: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: SPACING.md, backgroundColor: '#1a0c12' },
  cardText: { color: '#F6E6EC', fontFamily: 'Fraunces-SemiBoldItalic', fontSize: rf(16), lineHeight: rf(22), textAlign: 'center' },
  card: { padding: SPACING.md, borderRadius: RADIUS.lg, backgroundColor: T.surface, borderWidth: 1, borderColor: T.border, gap: SPACING.sm },
  input: { color: T.text, fontSize: rf(15), padding: SPACING.sm, borderRadius: RADIUS.md, backgroundColor: T.surfaceAlt, borderWidth: 1, borderColor: T.border },
  caption: { minHeight: rs(120), textAlignVertical: 'top' },
  count: { alignSelf: 'flex-end', color: T.textSecondary, fontSize: rf(12) },
  label: { color: T.text, fontSize: rf(14), fontFamily: 'DMSans-Bold' },
  hint: { color: T.textSecondary, fontSize: rf(12), lineHeight: rf(17) },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingVertical: 4 },
  toggleLabel: { color: T.text, fontSize: rf(14), fontFamily: 'DMSans-Bold' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs },
  chip: { height: rs(32), paddingHorizontal: 12, borderRadius: 999, justifyContent: 'center', backgroundColor: T.surfaceAlt, borderWidth: 1, borderColor: T.border },
  chipOn: { backgroundColor: T.primaryDim, borderColor: T.primary },
  chipText: { color: T.text, fontSize: rf(13), fontFamily: 'DMSans-SemiBold' },
  chipTextOn: { color: T.primary },
  optRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  optLetter: { width: rs(26), height: rs(26), borderRadius: rs(13), textAlign: 'center', lineHeight: rs(26), color: T.primary, backgroundColor: T.primaryDim, fontFamily: 'DMSans-Bold', fontSize: rf(12), overflow: 'hidden' },
});
