/** Photo mode: order (the first is the cover), whether they turn on their own, and the sound. */
import React, { useEffect, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ChevronLeft, ChevronRight, Plus, X } from 'lucide-react-native';
import { rf, rs, SPACING, RADIUS, HIT_SLOP } from '../../../utils/responsive';
import T from '../../../utils/theme';
import SoundPanel from './SoundPanel';
import { MAX_PHOTOS } from './model';

const PACES = [[0, 'Swipe'], [2, '2s'], [3, '3s'], [5, '5s']];

export default function StudioPhotos({ s: st, set, onAdd }) {
  const photos = st.photos.map((id) => st.media.find((m) => m.id === id)).filter(Boolean);
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (!st.photoSeconds || photos.length < 2) return undefined;
    const t = setInterval(() => setAt((i) => (i + 1) % photos.length), st.photoSeconds * 1000);
    return () => clearInterval(t);
  }, [st.photoSeconds, photos.length]);
  const shown = photos[Math.min(at, photos.length - 1)];

  const move = (i, dir) => set((x) => {
    const j = i + dir;
    if (j < 0 || j >= x.photos.length) return x;
    const p = [...x.photos];
    [p[i], p[j]] = [p[j], p[i]];
    return { ...x, photos: p };
  });

  return (
    <ScrollView contentContainerStyle={s.root}>
      <View style={s.stage}>
        {shown ? <Image source={{ uri: shown.url }} style={StyleSheet.absoluteFill} resizeMode="contain" /> : null}
        {photos.length > 1 ? (
          <View style={s.dots}>{photos.map((p, i) => <View key={p.id} style={[s.dot, i === at && s.dotOn]} />)}</View>
        ) : null}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.strip}>
        {photos.map((p, i) => (
          <TouchableOpacity key={p.id} style={[s.photo, i === at && s.photoOn]} onPress={() => setAt(i)}>
            <Image source={{ uri: p.url }} style={StyleSheet.absoluteFill} />
            {i === 0 ? <Text style={s.cover}>Cover</Text> : null}
            <View style={s.ctl}>
              <TouchableOpacity disabled={i === 0} onPress={() => move(i, -1)} hitSlop={HIT_SLOP} accessibilityLabel="Move left"><ChevronLeft size={rs(14)} color="#fff" strokeWidth={2} /></TouchableOpacity>
              <TouchableOpacity onPress={() => set((x) => ({ ...x, photos: x.photos.filter((id) => id !== p.id) }))} hitSlop={HIT_SLOP} accessibilityLabel="Remove"><X size={rs(14)} color="#fff" strokeWidth={2} /></TouchableOpacity>
              <TouchableOpacity disabled={i === photos.length - 1} onPress={() => move(i, 1)} hitSlop={HIT_SLOP} accessibilityLabel="Move right"><ChevronRight size={rs(14)} color="#fff" strokeWidth={2} /></TouchableOpacity>
            </View>
          </TouchableOpacity>
        ))}
        {photos.length < MAX_PHOTOS ? (
          <TouchableOpacity style={[s.photo, s.add]} onPress={onAdd} accessibilityLabel="Add photos"><Plus size={rs(22)} color={T.textSecondary} strokeWidth={2} /></TouchableOpacity>
        ) : null}
      </ScrollView>
      <View style={s.panel}>
        {photos.length > 1 ? (
          <View style={s.paceRow}>
            <Text style={s.label}>Turns</Text>
            <View style={s.seg}>
              {PACES.map(([v, l]) => (
                <TouchableOpacity key={v} style={[s.segBtn, st.photoSeconds === v && s.segOn]} onPress={() => set((x) => ({ ...x, photoSeconds: v }))}>
                  <Text style={[s.segText, st.photoSeconds === v && s.segTextOn]}>{l}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ) : null}
        <SoundPanel text={st.text} value={st.sound} onChange={(v) => set((x) => ({ ...x, sound: v }))} />
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  root: { padding: SPACING.md, gap: SPACING.md, paddingBottom: SPACING.xxl },
  stage: { alignSelf: 'center', width: '64%', aspectRatio: 9 / 16, borderRadius: RADIUS.lg, overflow: 'hidden', backgroundColor: '#000' },
  dots: { position: 'absolute', top: 8, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 4 },
  dot: { width: 16, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.35)' },
  dotOn: { backgroundColor: '#fff' },
  strip: { gap: SPACING.xs },
  photo: { width: rs(72), height: rs(106), borderRadius: RADIUS.md, overflow: 'hidden', borderWidth: 2, borderColor: 'transparent', backgroundColor: T.surfaceAlt },
  photoOn: { borderColor: T.primary },
  cover: { position: 'absolute', top: 4, left: 4, color: '#fff', fontSize: rf(10), fontFamily: 'DMSans-Bold', backgroundColor: T.primary, paddingHorizontal: 4, borderRadius: 4, overflow: 'hidden' },
  ctl: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', justifyContent: 'space-between', padding: 4, backgroundColor: 'rgba(0,0,0,0.5)' },
  add: { alignItems: 'center', justifyContent: 'center', borderStyle: 'dashed', borderColor: T.borderStrong },
  panel: { padding: SPACING.md, borderRadius: RADIUS.lg, backgroundColor: T.surface, borderWidth: 1, borderColor: T.border, gap: SPACING.sm },
  paceRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  label: { color: T.textSecondary, fontSize: rf(13), fontFamily: 'DMSans-Bold' },
  seg: { flexDirection: 'row', padding: 3, gap: 2, borderRadius: 999, backgroundColor: T.surfaceAlt, borderWidth: 1, borderColor: T.border },
  segBtn: { minWidth: rs(40), height: rs(30), paddingHorizontal: 10, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: T.primary },
  segText: { color: T.textSecondary, fontSize: rf(13), fontFamily: 'DMSans-Bold' },
  segTextOn: { color: '#fff' },
});
