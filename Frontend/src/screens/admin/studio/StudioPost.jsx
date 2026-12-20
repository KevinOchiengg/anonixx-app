/** Post step: a small preview beside the caption (tap it for the cover or the full preview), then socials;
 * everything else in a More settings sheet. Same as Web/components/admin/studio/PostStep.tsx. */
import React, { useEffect, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Slider from '@react-native-community/slider';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { Check, ChevronRight, Circle, Lock, Share2, X } from 'lucide-react-native';
import AdPreview from '../../../components/admin/AdPreview';
import { Overlay } from '../../../components/common/VideoOverlays';
import { fmtTime, showsAt } from '../../../utils/videoEdit';
import { rf, rs, SPACING, RADIUS, HIT_SLOP } from '../../../utils/responsive';
import T from '../../../utils/theme';
import SoundPanel from './SoundPanel';
import StudioOffer from './StudioOffer';
import StudioPollPhotos from './StudioPollPhotos';
import { MAX_TEXT, PAID_PREVIEW_SECONDS, PAID_PRICES, PROMO_HOURS, clipLength, mediaOf, offerCta, validLink } from './model';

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

const Row = ({ label, hint, on, set, disabled }) => (
  <View style={[s.toggle, disabled && { opacity: 0.6 }]}>
    <View style={{ flex: 1 }}>
      <Text style={s.toggleLabel}>{label}</Text>
      <Text style={s.hint}>{hint}</Text>
    </View>
    <Switch value={on} onValueChange={set} disabled={disabled} trackColor={{ true: T.primary, false: T.surfaceAlt }} thumbColor="#fff" />
  </View>
);

const Err = ({ issue, field }) => (issue?.field === field ? <Text style={s.err} accessibilityRole="alert">{issue.msg}</Text> : null);

const shortWhen = (v) => new Date(v).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });

const Chip = ({ label, on, onPress, wide }) => (
  <TouchableOpacity style={[s.chip, on && s.chipOn, wide && s.chipWide]} onPress={onPress} hitSlop={HIT_SLOP} accessibilityState={{ selected: !!on }}>
    <Text style={[s.chipText, on && s.chipTextOn]}>{label}</Text>
  </TouchableOpacity>
);

const THUMB_W = rs(100);
const BIG_W = rs(240);

// The drop as the feed will show it: the cover frame with its text, the first photo, or the card.
function Preview({ st, w = BIG_W }) {
  const h = w * (16 / 9);
  const small = w < rs(160);
  const [frame, setFrame] = useState(null);
  const total = clipLength(st.clip);
  const coverAt = Math.min(st.coverAt, Math.max(0, total - 0.05));
  const clipMedia = st.format === 'video' && st.clip ? mediaOf(st, st.clip.media) : null;
  const frameAt = (st.clip?.start ?? 0) + coverAt;
  const photo = st.format === 'photo' ? st.media.find((m) => m.id === st.photos[0]) : null;

  useEffect(() => {
    if (!clipMedia) return undefined;
    let gone = false;
    const t = setTimeout(() => {
      VideoThumbnails.getThumbnailAsync(clipMedia.url, { time: Math.round(frameAt * 1000), quality: 0.6 })
        .then(({ uri }) => { if (!gone) setFrame(uri); })
        .catch(() => {});
    }, 200);
    return () => { gone = true; clearTimeout(t); };
  }, [clipMedia?.url, frameAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const words = st.text.trim();
  return (
    <View style={[s.preview, { width: w, height: h }]}>
      {clipMedia ? (
        <>
          {frame ? <Image source={{ uri: frame }} style={StyleSheet.absoluteFill} resizeMode={clipMedia.w / clipMedia.h >= 0.7 ? 'contain' : 'cover'} /> : null}
          {st.layers.filter((l) => showsAt(l, coverAt)).map((l) => <Overlay key={l.id} o={l} width={w} height={h} />)}
        </>
      ) : photo ? (
        <Image source={{ uri: photo.url }} style={StyleSheet.absoluteFill} resizeMode="cover" />
      ) : (
        <View style={[s.face, small && s.faceSmall]}>
          <Text style={[s.cardText, small && s.cardSmall]} numberOfLines={small ? 9 : 12}>
            {words || (st.format === 'poll' ? st.question.trim() || 'Your question' : small ? 'Your words' : 'Your words show up here.')}
          </Text>
        </View>
      )}
    </View>
  );
}

// What makes people tap an offer.
function OfferChecks({ st }) {
  const o = st.offer;
  const words = st.text.trim();
  const checks = [
    [!!o.shop.trim(), 'Shop named'],
    [Number(o.price) > 0, 'Price shown'],
    [validLink(o.link), 'Link added (tap Test link)'],
    [!!words && words.length <= 120, 'Short caption, under 120 characters'],
  ];
  return (
    <View style={s.checks}>
      {checks.map(([ok, label]) => (
        <View key={label} style={s.check}>
          {ok ? <Check size={16} color={T.primary} /> : <Circle size={16} color={T.textMuted} />}
          <Text style={[s.checkText, ok && s.checkOk]}>{label}</Text>
        </View>
      ))}
    </View>
  );
}

function OfferAd({ st }) {
  const clip = st.format === 'video' && st.clip ? mediaOf(st, st.clip.media) : null;
  const photo = st.format === 'photo' ? st.media.find((m) => m.id === st.photos[0]) : null;
  return (
    <AdPreview ad={{
      title: st.text, cta: offerCta(st.offer), media_url: clip?.url || photo?.url || null, media_type: clip ? 'video' : 'image',
      price: Number(st.offer.price) > 0 ? Number(st.offer.price) : null, currency: st.offer.currency,
    }} />
  );
}

export default function StudioPost({ s: st, set, isSuper, offerMeta, paid, onPaid, canPay, bestTimes, issue }) {
  const [sheet, setSheet] = useState(false);
  const [big, setBig] = useState(false);
  const put = (k, v) => set((x) => ({ ...x, [k]: v }));
  const pollMode = st.pollMode || 'none';
  const total = clipLength(st.clip);
  const later = !!st.laterAt;
  const canOffer = isSuper && (st.format === 'video' || st.format === 'photo');
  const offer = canOffer && st.offer.on;
  const hasSound = st.format === 'text' || st.format === 'poll';

  useEffect(() => { if (issue?.field === 'later') setSheet(true); }, [issue]);

  const summary = [
    `${offer ? 'Starts' : 'Posts'} ${later ? shortWhen(st.laterAt) : 'now'}`,
    offer || st.format === 'video' || st.format === 'photo' ? null : st.mature ? 'Mature' : 'Not mature',
    hasSound ? (st.sound ? 'Sound on' : 'Sound off') : null,
    st.promo ? (st.promo === 'pin' ? 'Pinned' : 'Boosted') : null,
    paid ? `${paid} coins` : null,
  ].filter(Boolean).join(' · ');

  return (
    <>
      <ScrollView contentContainerStyle={s.root} keyboardShouldPersistTaps="handled">
        {canOffer ? (
          <View style={s.seg}>
            <Chip label="Drop" on={!offer} onPress={() => put('offer', { ...st.offer, on: false })} wide />
            <Chip label="Affiliate offer" on={offer} onPress={() => { put('offer', { ...st.offer, on: true }); onPaid(0); }} wide />
          </View>
        ) : null}
        {st.format === 'poll' ? (
          <View style={s.block}>
            <Text style={s.label}>Question</Text>
            <TextInput style={[s.input, issue?.field === 'question' && s.inputBad]} value={st.question} onChangeText={(v) => put('question', v)} maxLength={140} placeholder="Ask something" placeholderTextColor={T.textMuted} />
            <Err issue={issue} field="question" />
            <StudioPollPhotos mode={pollMode} pics={st.pollPics || []} names={st.options} issue={issue}
              onMode={(m) => set((x) => ({ ...x, pollMode: m, options: m === 'none' ? x.options : x.options.slice(0, 2) }))}
              onPics={(p) => put('pollPics', p)}
              onName={(i, v) => set((x) => ({ ...x, options: x.options.map((o, j) => (j === i ? v : o)) }))} />
            {pollMode === 'none' ? (
              <>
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
                <Err issue={issue} field="options" />
              </>
            ) : null}
          </View>
        ) : null}

        <View style={s.composeRow}>
          <TouchableOpacity onPress={() => setBig(true)} activeOpacity={0.8} accessibilityRole="button"
            accessibilityLabel={st.format === 'video' ? 'Edit cover' : 'Preview'}>
            <Preview st={st} w={THUMB_W} />
            <View style={s.thumbTag} pointerEvents="none"><Text style={s.thumbTagText}>{st.format === 'video' ? 'Edit cover' : 'Preview'}</Text></View>
          </TouchableOpacity>
          <View style={[s.block, { flex: 1 }]}>
            <Text style={s.label}>{st.format === 'poll' ? 'A line under it (optional)' : 'Caption'}</Text>
            <TextInput
              style={[s.input, s.caption, issue?.field === 'text' && s.inputBad]}
              value={st.text}
              onChangeText={(v) => put('text', v)}
              maxLength={MAX_TEXT}
              multiline
              placeholder={st.format === 'text' ? "Say what people can't say out loud…" : st.format === 'poll' ? 'Say why it matters' : 'Write a caption…'}
              placeholderTextColor={T.textMuted}
            />
            <Err issue={issue} field="text" />
            <Text style={[s.count, MAX_TEXT - st.text.length <= 20 && { color: T.warn }]}>{MAX_TEXT - st.text.length} left</Text>
          </View>
        </View>

        {offer ? <OfferChecks st={st} /> : null}
        {offer && st.format === 'photo' && st.photos.length > 1 ? <Text style={s.hint}>Offers show the first photo.</Text> : null}
        {offer ? <View><StudioOffer offer={st.offer} meta={offerMeta} onChange={(o) => put('offer', o)} /><Err issue={issue} field="offer" /></View> : null}

        {!offer && (st.format === 'video' || st.format === 'photo') ? (
          <View style={s.block}>
            <Text style={s.label}>Who is this for?</Text>
            <View style={s.seg}>
              <Chip label="Safe for everyone" wide on={st.audience === 'all'} onPress={() => set((x) => ({ ...x, audience: 'all', mature: false }))} />
              <Chip label="18+ only" wide on={st.audience === 'adult'} onPress={() => set((x) => ({ ...x, audience: 'adult', mature: true, share: false }))} />
            </View>
            {issue?.field === 'audience' ? <Err issue={issue} field="audience" />
              : <Text style={s.hint}>{st.audience === 'adult' ? 'Blurred until tapped, hidden from guests and Google, never sent to socials.' : st.audience === 'all' ? 'Shown to everyone, including guests, Google and our socials.' : 'Anything explicit is 18+.'}</Text>}
          </View>
        ) : null}

        {!offer ? (
          <View style={s.shareCard}>
            <View style={[s.shareIc, st.mature && { backgroundColor: T.surfaceAlt }]}>
              {st.mature ? <Lock size={rs(18)} color={T.textSecondary} strokeWidth={2} /> : <Share2 size={rs(18)} color={T.primary} strokeWidth={2} />}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.toggleLabel}>Share to Anonixx socials</Text>
              <Text style={s.hint}>{st.mature ? '18+ stays on Anonixx.' : 'Instagram, Facebook and X, a few at a time.'}</Text>
            </View>
            <Switch value={st.share && !st.mature} disabled={st.mature} onValueChange={(v) => put('share', v)} trackColor={{ true: T.primary, false: T.surfaceAlt }} thumbColor="#fff" />
          </View>
        ) : null}

        <TouchableOpacity style={s.summary} onPress={() => setSheet(true)} accessibilityRole="button" accessibilityLabel={`More settings. ${summary}`}>
          <View style={{ flex: 1 }}>
            <Text style={s.toggleLabel}>More settings</Text>
            <Text style={s.hint}>{summary}</Text>
          </View>
          <ChevronRight size={rs(18)} color={T.textSecondary} strokeWidth={2} />
        </TouchableOpacity>
        <Err issue={issue} field="later" />
      </ScrollView>

      <Modal visible={big} transparent animationType="slide" onRequestClose={() => setBig(false)}>
        <Pressable style={s.sheetBack} onPress={() => setBig(false)} accessibilityLabel="Close preview" />
        <View style={s.sheet}>
          <View style={s.grip} />
          <View style={s.sheetHead}>
            <Text style={s.sheetTitle}>{st.format === 'video' ? 'Cover' : 'Preview'}</Text>
            <TouchableOpacity onPress={() => setBig(false)} hitSlop={HIT_SLOP}><Text style={s.doneText}>Done</Text></TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={s.sheetBody}>
            {offer ? <OfferAd st={st} /> : <Preview st={st} />}
            {st.format === 'video' ? (
              <View style={s.cover}>
                <Text style={s.hint}>Cover at {fmtTime(st.coverAt)}</Text>
                <Slider minimumValue={0} maximumValue={Math.max(0.1, total - 0.1)} step={0.1} value={Math.min(st.coverAt, total)}
                  minimumTrackTintColor={T.primary} maximumTrackTintColor={T.borderStrong} thumbTintColor={T.primary}
                  onSlidingComplete={(v) => put('coverAt', v)} />
              </View>
            ) : null}
          </ScrollView>
        </View>
      </Modal>

      <Modal visible={sheet} transparent animationType="slide" onRequestClose={() => setSheet(false)}>
        <Pressable style={s.sheetBack} onPress={() => setSheet(false)} accessibilityLabel="Close settings" />
        <View style={s.sheet}>
          <View style={s.grip} />
          <View style={s.sheetHead}>
            <Text style={s.sheetTitle}>More settings</Text>
            <TouchableOpacity onPress={() => setSheet(false)} hitSlop={HIT_SLOP}><Text style={s.doneText}>Done</Text></TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={s.sheetBody} keyboardShouldPersistTaps="handled">
            <View style={s.block}>
              <Text style={s.label}>{offer ? 'Starts' : 'When'}</Text>
              <View style={s.chips}>
                <Chip label="Now" on={!later} onPress={() => put('laterAt', '')} />
                {presets().map(([l, d]) => <Chip key={l} label={l} on={st.laterAt === d.toISOString()} onPress={() => put('laterAt', d.toISOString())} />)}
                {bestTimes.map((b) => {
                  const d = new Date(b.at_utc);
                  const l = `${d.toLocaleDateString(undefined, { weekday: 'short' })} ${d.toLocaleTimeString(undefined, { hour: 'numeric' })}`;
                  return <Chip key={b.at_utc} label={l} on={st.laterAt === d.toISOString()} onPress={() => put('laterAt', d.toISOString())} />;
                })}
              </View>
              {later ? <Text style={s.hint}>{offer ? 'Starts' : 'Goes live'} {new Date(st.laterAt).toLocaleString(undefined, { weekday: 'long', hour: 'numeric', minute: '2-digit' })}.</Text> : null}
              <Err issue={issue} field="later" />
            </View>

            {!offer && st.format !== 'photo' ? (
              <View style={s.card}>
                {st.format === 'video' || st.format === 'photo' ? null : <Row label="Mature (18+)" hint="Blurred until someone taps to see it. Never goes to socials." on={st.mature}
                  set={(v) => set((x) => ({ ...x, mature: v, share: v ? false : x.share }))} />}
                {st.format === 'video' && !paid ? <Row label="Guests see 9 seconds" hint="Then they sign up to watch the rest." on={st.guestPreview} set={(v) => put('guestPreview', v)} /> : null}
              </View>
            ) : null}

            {hasSound ? (
              <View style={s.block}>
                <Text style={s.label}>Sound</Text>
                <SoundPanel text={st.text} value={st.sound} onChange={(v) => put('sound', v)} />
              </View>
            ) : null}

            {isSuper && !offer ? (
              <View style={s.block}>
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
          </ScrollView>
        </View>
      </Modal>
    </>
  );
}

const s = StyleSheet.create({
  root: { padding: SPACING.md, gap: SPACING.md, paddingBottom: rs(120) },
  cover: { gap: 2 },
  composeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm },
  thumbTag: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: 14, paddingBottom: 6, borderBottomLeftRadius: RADIUS.lg, borderBottomRightRadius: RADIUS.lg, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center' },
  thumbTagText: { color: '#fff', fontSize: rf(12), fontFamily: 'DMSans-Bold' },
  checks: { gap: 6 },
  check: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  checkText: { color: T.textSecondary, fontSize: rf(13) },
  checkOk: { color: T.text },
  block: { gap: SPACING.xs },
  seg: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: 999, backgroundColor: T.surface },
  chipWide: { flex: 1, alignItems: 'center', borderWidth: 0, backgroundColor: 'transparent' },
  inputBad: { borderColor: T.primary },
  err: { color: '#FF8A76', fontSize: rf(13), fontFamily: 'DMSans-SemiBold' },
  shareCard: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, padding: SPACING.md, borderRadius: RADIUS.lg, backgroundColor: T.surface, borderWidth: 1, borderColor: T.border },
  shareIc: { width: rs(40), height: rs(40), borderRadius: rs(12), alignItems: 'center', justifyContent: 'center', backgroundColor: T.primaryDim },
  summary: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, padding: SPACING.md, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: T.border },
  sheetBack: { flex: 1, backgroundColor: 'rgba(5,7,12,0.7)' },
  sheet: { maxHeight: '86%', backgroundColor: T.background, borderTopLeftRadius: rs(26), borderTopRightRadius: rs(26), borderWidth: 1, borderColor: T.border, borderBottomWidth: 0 },
  grip: { alignSelf: 'center', width: rs(40), height: 4, borderRadius: 4, marginTop: SPACING.sm, backgroundColor: T.borderStrong },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: SPACING.md, paddingTop: SPACING.sm },
  sheetTitle: { color: T.text, fontSize: rf(22), fontFamily: 'Fraunces-SemiBoldItalic' },
  doneText: { color: T.primary, fontSize: rf(15), fontFamily: 'DMSans-Bold', paddingVertical: SPACING.xs },
  sheetBody: { padding: SPACING.md, gap: SPACING.md, paddingBottom: rs(40) },
  preview: { alignSelf: 'center', borderRadius: RADIUS.lg, overflow: 'hidden', backgroundColor: '#000' },
  face: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: SPACING.md, backgroundColor: '#1a0c12' },
  faceSmall: { padding: 8, alignItems: 'flex-start', justifyContent: 'flex-start' },
  cardSmall: { fontSize: rf(11), lineHeight: rf(15), textAlign: 'left' },
  cardText: { color: '#F6E6EC', fontFamily: 'Fraunces-SemiBoldItalic', fontSize: rf(16), lineHeight: rf(22), textAlign: 'center' },
  card: { padding: SPACING.md, borderRadius: RADIUS.lg, backgroundColor: T.surface, borderWidth: 1, borderColor: T.border, gap: SPACING.sm },
  input: { color: T.text, fontSize: rf(15), padding: SPACING.sm, borderRadius: RADIUS.md, backgroundColor: T.surfaceAlt, borderWidth: 1, borderColor: T.border },
  caption: { minHeight: rs(150), textAlignVertical: 'top' },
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
