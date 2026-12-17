/** Poll type and picture poll photos, each side named on its photo. Web twin: Web/components/admin/studio/PollPhotos.tsx. */
import React, { useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { ImagePlus, X } from 'lucide-react-native';
import { uploadToR2 } from '../../../utils/upload';
import { rf, rs, SPACING, HIT_SLOP } from '../../../utils/responsive';
import T from '../../../utils/theme';

const MODES = [['none', 'Words'], ['two', 'Two photos'], ['one', 'One split photo']];
const SIDES = ['left', 'right'];

export default function StudioPollPhotos({ mode = 'none', pics = [], names = [], issue, onMode, onPics, onName }) {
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
  const shown = issue && ['pics', 'name0', 'name1'].includes(issue.field) ? issue.msg : error;
  return (
    <View style={s.wrap}>
      <View style={s.seg}>
        {MODES.map(([id, label]) => (
          <TouchableOpacity key={id} hitSlop={HIT_SLOP} style={[s.segBtn, mode === id && s.segOn]} accessibilityState={{ selected: mode === id }}
            onPress={() => { onMode(id); onPics(id === 'two' ? pics.slice(0, 2) : id === 'one' ? pics.slice(0, 1) : []); }}>
            <Text style={[s.segText, mode === id && s.segTextOn]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {slots.length ? (
        <>
          <View style={s.frame}>
            {slots.map((i) => (
              <TouchableOpacity key={i} style={[s.slot, i ? s.slotRight : null]} onPress={() => pick(i)} disabled={busy >= 0} activeOpacity={0.8}
                accessibilityLabel={mode === 'one' ? 'Choose the photo' : `Choose the ${SIDES[i]} photo`}>
                {pics[i] ? <Image source={{ uri: pics[i] }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : (
                  <View style={s.add}>
                    {busy === i ? <ActivityIndicator color={T.primary} /> : <ImagePlus size={rs(22)} color={T.textSecondary} strokeWidth={2} />}
                    <Text style={s.addText}>{busy === i ? 'Uploading…' : mode === 'one' ? 'Add the photo' : `Add the ${SIDES[i]} photo`}</Text>
                  </View>
                )}
                {pics[i] ? (
                  <TouchableOpacity style={[s.clear, i || mode === 'one' ? { right: 8 } : { left: 8 }]} hitSlop={HIT_SLOP} accessibilityLabel="Remove photo"
                    onPress={() => onPics(pics.map((p, j) => (j === i ? '' : p)))}>
                    <X size={rs(14)} color="#fff" strokeWidth={2.4} />
                  </TouchableOpacity>
                ) : null}
              </TouchableOpacity>
            ))}
            {mode === 'two' ? <View pointerEvents="none" style={s.or}><Text style={s.orText}>or</Text></View> : null}
            {[0, 1].map((i) => (
              <TextInput key={i} value={names[i] || ''} onChangeText={(v) => onName(i, v)} maxLength={60}
                placeholder="Name this side" placeholderTextColor="rgba(234,234,240,0.6)" accessibilityLabel={`Name for the ${SIDES[i]} side`}
                style={[s.name, i ? { right: 10 } : { left: 10 }, issue?.field === `name${i}` && s.nameBad]} />
            ))}
          </View>
          {shown ? <Text style={s.error}>{shown}</Text>
            : <Text style={s.hint}>{mode === 'two' ? 'Left photo is A, right is B. Both are cropped to fit.' : 'One choice on each side. Left is A, right is B.'}</Text>}
        </>
      ) : error ? <Text style={s.error}>{error}</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: SPACING.sm },
  seg: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: 999, backgroundColor: T.surfaceAlt },
  segBtn: { flex: 1, height: rs(36), borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: T.primaryDim },
  segText: { color: T.textSecondary, fontSize: rf(13), fontFamily: 'DMSans-SemiBold' },
  segTextOn: { color: T.primary, fontFamily: 'DMSans-Bold' },
  frame: { flexDirection: 'row', aspectRatio: 7 / 5, borderRadius: rs(18), overflow: 'hidden', backgroundColor: T.surfaceAlt, borderWidth: 1, borderColor: T.border },
  slot: { flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  slotRight: { borderLeftWidth: 2, borderLeftColor: 'rgba(255,255,255,0.85)' },
  add: { alignItems: 'center', gap: 6, marginBottom: rs(40) },
  addText: { color: T.textSecondary, fontSize: rf(13), fontFamily: 'DMSans-SemiBold' },
  clear: { position: 'absolute', top: 8, width: rs(30), height: rs(30), borderRadius: rs(15), alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(11,15,24,0.8)' },
  or: { position: 'absolute', left: '50%', top: '40%', width: rs(36), height: rs(36), marginLeft: -rs(18), marginTop: -rs(18), borderRadius: rs(18), alignItems: 'center', justifyContent: 'center', backgroundColor: '#0b0f18', borderWidth: 2, borderColor: 'rgba(255,255,255,0.9)' },
  orText: { color: '#fff', fontFamily: 'Fraunces-SemiBoldItalic', fontSize: rf(15) },
  name: { position: 'absolute', bottom: 10, width: '44%', height: rs(40), borderRadius: 999, borderWidth: 2, borderColor: 'transparent', backgroundColor: 'rgba(11,15,24,0.82)', color: '#fff', textAlign: 'center', fontSize: rf(14), fontFamily: 'DMSans-Bold', paddingHorizontal: 10 },
  nameBad: { borderColor: T.primary },
  hint: { color: T.textSecondary, fontSize: rf(12), lineHeight: rf(17) },
  error: { color: '#FF8A76', fontSize: rf(13), fontFamily: 'DMSans-SemiBold' },
});
