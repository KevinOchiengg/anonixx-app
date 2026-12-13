/** Picture poll photos: two photos side by side, or one photo already split. Web twin: Web/components/admin/studio/PollPhotos.tsx. */
import React, { useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { ImagePlus, X } from 'lucide-react-native';
import { uploadToR2 } from '../../../utils/upload';
import { rf, rs, SPACING, HIT_SLOP } from '../../../utils/responsive';
import T from '../../../utils/theme';

const MODES = [['none', 'No photo'], ['two', 'Two photos'], ['one', 'One photo, split']];

export default function StudioPollPhotos({ mode = 'none', pics = [], labels = [], onMode, onPics }) {
  const [busy, setBusy] = useState(-1);
  const [error, setError] = useState('');

  const pick = async (slot) => {
    setError('');
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85 });
    if (r.canceled || !r.assets?.[0]) return;
    setBusy(slot);
    try {
      const a = r.assets[0];
      const url = await uploadToR2(a.uri, 'image', a.mimeType || 'image/jpeg');
      const next = [...pics];
      next[slot] = url;
      onPics(next);
    } catch (e) { setError(e.message || 'Upload failed. Try again.'); } finally { setBusy(-1); }
  };

  const slots = mode === 'two' ? [0, 1] : mode === 'one' ? [0] : [];
  return (
    <View style={s.wrap}>
      <Text style={s.label}>Photos</Text>
      <View style={s.chips}>
        {MODES.map(([id, label]) => (
          <TouchableOpacity key={id} hitSlop={HIT_SLOP} style={[s.chip, mode === id && s.chipOn]}
            onPress={() => { onMode(id); onPics(id === 'two' ? pics.slice(0, 2) : id === 'one' ? pics.slice(0, 1) : []); }}>
            <Text style={[s.chipText, mode === id && s.chipTextOn]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {slots.length ? (
        <>
          <View style={s.frame}>
            {slots.map((i) => (
              <TouchableOpacity key={i} style={[s.slot, i ? s.slotRight : null]} onPress={() => pick(i)} disabled={busy >= 0} activeOpacity={0.8}
                accessibilityLabel={mode === 'one' ? 'Add the photo' : i ? 'Right photo' : 'Left photo'}>
                {pics[i] ? <Image source={{ uri: pics[i] }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : (
                  <View style={s.add}>
                    {busy === i ? <ActivityIndicator color={T.primary} /> : <ImagePlus size={rs(22)} color={T.textSecondary} strokeWidth={2} />}
                    <Text style={s.addText}>{busy === i ? 'Uploading…' : mode === 'one' ? 'Add the photo' : i ? 'Right photo' : 'Left photo'}</Text>
                  </View>
                )}
                {pics[i] ? (
                  <TouchableOpacity style={s.clear} hitSlop={HIT_SLOP} accessibilityLabel="Remove photo"
                    onPress={() => onPics(pics.map((p, j) => (j === i ? '' : p)))}>
                    <X size={rs(14)} color="#fff" strokeWidth={2.4} />
                  </TouchableOpacity>
                ) : null}
              </TouchableOpacity>
            ))}
            {mode === 'two' ? <View pointerEvents="none" style={s.or}><Text style={s.orText}>or</Text></View> : null}
            {[0, 1].map((i) => (
              <Text key={i} pointerEvents="none" numberOfLines={1} style={[s.tag, i ? { right: 10 } : { left: 10 }]}>
                {labels[i]?.trim() || (i ? 'Right' : 'Left')}
              </Text>
            ))}
          </View>
          <Text style={s.hint}>{mode === 'two' ? 'Left photo is option A, right is option B. Both are cropped to fit.' : 'Use a photo with one choice on each side. Left is A, right is B.'}</Text>
        </>
      ) : null}
      {error ? <Text style={s.error}>{error}</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: SPACING.sm },
  label: { color: T.text, fontSize: rf(14), fontFamily: 'DMSans-Bold' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { height: rs(32), paddingHorizontal: 12, borderRadius: 999, justifyContent: 'center', backgroundColor: T.surfaceAlt, borderWidth: 1, borderColor: T.border },
  chipOn: { backgroundColor: T.primary, borderColor: T.primary },
  chipText: { color: T.textSecondary, fontSize: rf(13), fontWeight: '700' },
  chipTextOn: { color: '#fff' },
  frame: { flexDirection: 'row', aspectRatio: 7 / 4, borderRadius: rs(18), overflow: 'hidden', backgroundColor: T.surfaceAlt, borderWidth: 1, borderColor: T.border },
  slot: { flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  slotRight: { borderLeftWidth: 2, borderLeftColor: 'rgba(255,255,255,0.85)' },
  add: { alignItems: 'center', gap: 6 },
  addText: { color: T.textSecondary, fontSize: rf(13), fontWeight: '600' },
  clear: { position: 'absolute', top: 8, right: 8, width: rs(28), height: rs(28), borderRadius: rs(14), alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(11,15,24,0.8)' },
  or: { position: 'absolute', left: '50%', top: '50%', width: rs(36), height: rs(36), marginLeft: -rs(18), marginTop: -rs(18), borderRadius: rs(18), alignItems: 'center', justifyContent: 'center', backgroundColor: '#0b0f18', borderWidth: 2, borderColor: 'rgba(255,255,255,0.9)' },
  orText: { color: '#fff', fontStyle: 'italic', fontSize: rf(15) },
  tag: { position: 'absolute', bottom: 10, maxWidth: '45%', paddingHorizontal: 11, paddingVertical: 5, borderRadius: 999, overflow: 'hidden', backgroundColor: 'rgba(11,15,24,0.78)', color: '#fff', fontSize: rf(12), fontWeight: '700' },
  hint: { color: T.textSecondary, fontSize: rf(12), lineHeight: rf(17) },
  error: { color: T.primary, fontSize: rf(12) },
});
