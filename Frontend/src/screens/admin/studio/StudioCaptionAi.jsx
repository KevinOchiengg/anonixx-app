/** Post Studio, video and photo posts: AI reads the media and offers captions, plus a verified offer when one fits.
 * Web twin: Web/components/admin/studio/CaptionAiPanel.tsx. */
import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { RefreshCw, Sparkles, X } from 'lucide-react-native';
import { rf, rs, SPACING, RADIUS, HIT_SLOP } from '../../../utils/responsive';
import T from '../../../utils/theme';
import { STYLE_LABEL, TONES, captionText, pickFrom, words } from '../../../utils/captionAi';

export default function StudioCaptionAi({ run, pick, onPick }) {
  const [tones, setTones] = useState(['playful', 'flirty']);
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const go = async (regenerate) => {
    setBusy(true);
    setError('');
    try { setRes(await run(tones, regenerate)); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const toggle = (t) => setTones((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : cur.length < 3 ? [...cur, t] : cur));

  return (
    <View style={s.card}>
      <View style={s.head}>
        <Sparkles size={rs(16)} color={T.primary} strokeWidth={2} />
        <Text style={s.label}>AI captions</Text>
      </View>
      <View style={s.chips}>
        {TONES.map((t) => (
          <TouchableOpacity key={t} style={[s.chip, tones.includes(t) && s.chipOn]} onPress={() => toggle(t)} hitSlop={HIT_SLOP}>
            <Text style={[s.chipText, tones.includes(t) && s.chipTextOn]}>{t}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <TouchableOpacity style={[s.primary, (busy || !tones.length) && { opacity: 0.5 }]} disabled={busy || !tones.length} onPress={() => go(!!res)}>
        {busy ? <ActivityIndicator color="#fff" size="small" /> : res ? <RefreshCw size={rs(16)} color="#fff" strokeWidth={2} /> : null}
        <Text style={s.primaryText}>{busy ? (res ? 'Writing…' : 'Looking at it…') : res ? 'Try again' : 'Write captions'}</Text>
      </TouchableOpacity>
      {error ? <Text style={s.err}>{error}</Text> : null}

      {res?.scene ? (
        <Text style={s.read}>
          {res.scene.summary} <Text style={s.emo}>{words(res.primary_emotion)}{res.secondary_emotions.length ? ` · ${res.secondary_emotions.map(words).join(', ')}` : ''}</Text>
          {res.uncertain.length ? `\nNot sure: ${res.uncertain.join('; ')}` : ''}
        </Text>
      ) : null}

      {res?.status === 'needs_review' ? <Text style={s.warn}>Someone in this post may be under 18. Check it before posting. No captions were written.</Text> : null}
      {res?.status === 'explicit' ? (
        <View style={s.warnBox}>
          <Text style={s.warnText}>Explicit post: AI captions are off for these.{res.bank_caption ? `\nFrom the caption bank: “${res.bank_caption}”` : ''}</Text>
          {res.bank_caption ? <TouchableOpacity style={s.use} onPress={() => onPick(null, res.bank_caption)}><Text style={s.useText}>Use</Text></TouchableOpacity> : null}
        </View>
      ) : null}
      {res?.status === 'empty' ? <Text style={s.warn}>Nothing usable came back. Try other tones or write it yourself.</Text> : null}

      {(res?.captions || []).map((c, i) => {
        const p = pickFrom(res, c);
        const on = pick?.analysisId === res.id && pick.text === p.text;
        return (
          <View key={i} style={[s.option, on && s.optionOn]}>
            <Text style={s.tag}>{STYLE_LABEL[c.style]}{c.style === 'commercial' && res.offer_title ? ` · ${res.offer_title}` : ''}</Text>
            <Text style={s.optText}>{captionText(c)}</Text>
            {c.disclosure ? <Text style={s.small}>{c.disclosure}</Text> : null}
            <TouchableOpacity style={[s.use, on && s.useOn]} onPress={() => onPick(p, p.text)}>
              <Text style={[s.useText, on && { color: '#fff' }]}>{on ? 'Using this' : 'Use'}</Text>
            </TouchableOpacity>
          </View>
        );
      })}

      {pick?.offerId ? (
        <View style={s.offerRow}>
          <Text style={[s.small, { flex: 1, color: T.text }]}>Offer attached: {pick.offerName}. A labelled link and the disclosure show on the post.</Text>
          <TouchableOpacity onPress={() => onPick({ ...pick, offerId: null, offerName: null })} hitSlop={HIT_SLOP} accessibilityLabel="Remove the offer">
            <X size={rs(18)} color={T.text} strokeWidth={2} />
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: { padding: SPACING.md, borderRadius: RADIUS.lg, backgroundColor: T.surface, borderWidth: 1, borderColor: T.border, gap: SPACING.sm },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  label: { color: T.text, fontSize: rf(14), fontFamily: 'DMSans-Bold' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { height: rs(30), paddingHorizontal: 12, borderRadius: 999, justifyContent: 'center', backgroundColor: T.surfaceAlt, borderWidth: 1, borderColor: T.border },
  chipOn: { backgroundColor: T.primaryDim, borderColor: T.primary },
  chipText: { color: T.text, fontSize: rf(13), fontFamily: 'DMSans-SemiBold' },
  chipTextOn: { color: T.primary },
  primary: { flexDirection: 'row', gap: 8, height: rs(44), borderRadius: 999, backgroundColor: T.primary, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#fff', fontSize: rf(15), fontFamily: 'DMSans-Bold' },
  err: { color: T.danger, fontSize: rf(13) },
  read: { color: T.textSecondary, fontSize: rf(13), lineHeight: rf(19) },
  emo: { color: T.primary, fontFamily: 'DMSans-Bold', textTransform: 'capitalize' },
  warn: { color: T.warn, fontSize: rf(13), lineHeight: rf(19) },
  warnBox: { gap: 8, padding: SPACING.sm, borderRadius: RADIUS.md, backgroundColor: 'rgba(251,191,36,0.1)' },
  warnText: { color: T.warn, fontSize: rf(13), lineHeight: rf(19) },
  option: { gap: 6, padding: SPACING.sm, borderRadius: RADIUS.md, backgroundColor: T.surfaceAlt, borderWidth: 1, borderColor: T.border },
  optionOn: { borderColor: T.primary },
  tag: { color: T.primary, fontSize: rf(11), fontFamily: 'DMSans-Bold', letterSpacing: 0.5, textTransform: 'uppercase' },
  optText: { color: T.text, fontSize: rf(15), lineHeight: rf(21) },
  small: { color: T.textSecondary, fontSize: rf(12) },
  use: { alignSelf: 'flex-start', height: rs(34), paddingHorizontal: 16, borderRadius: 999, justifyContent: 'center', borderWidth: 1, borderColor: T.border, backgroundColor: T.surface },
  useOn: { backgroundColor: T.primary, borderColor: T.primary },
  useText: { color: T.text, fontSize: rf(13), fontFamily: 'DMSans-Bold' },
  offerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
