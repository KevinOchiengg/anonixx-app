/** The 18+ question for guests, and the screen for those under 18. Web twin: Web/components/AgeQuestion.tsx. */
import React from 'react';
import { BackHandler, Linking, Modal, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Lock } from 'lucide-react-native';

import Wordmark from '../common/Wordmark';
import { answerAdult } from '../../utils/adultAnswer';
import { THEME } from '../../utils/theme';
import { rf, rp, rs } from '../../utils/responsive';

const W = 390;
const H = 500;
const FOLDS = 5;
const GAP = 26;
const STEP = (W / 2 - GAP) / FOLDS;
const TERMS_URL = 'https://anonixx.com/terms';

const sway = (i) => GAP * 0.75 * (i / FOLDS) ** 2;
const fold = (i, x) => {
  const a = i * STEP;
  const b = a + STEP + 1.5;
  const sa = sway(i);
  const sb = sway(i + 1);
  return `M${x(a)} 0H${x(b)}C${x(b + sb)} ${H * 0.35} ${x(b - sb * 0.6)} ${H * 0.7} ${x(b - sb * 1.5)} ${H}`
    + `H${x(a - sa * 1.5)}C${x(a - sa * 0.6)} ${H * 0.7} ${x(a + sa)} ${H * 0.35} ${x(a)} 0Z`;
};
const LEFT = Array.from({ length: FOLDS }, (_, i) => fold(i, (v) => v));
const RIGHT = Array.from({ length: FOLDS }, (_, i) => fold(i, (v) => W - v));
const CLOTH = [['0', '#0d121d'], ['0.55', '#232a3e'], ['0.86', '#39334a'], ['1', '#7a4148']];
const clothStops = () => CLOTH.map(([offset, color]) => <Stop key={offset} offset={offset} stopColor={color} />);

const Curtain = React.memo(() => (
  <Svg style={s.curtain} width="100%" height="59%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMin slice">
    <Defs>
      <LinearGradient id="left" x1="0" y1="0" x2="1" y2="0">{clothStops()}</LinearGradient>
      <LinearGradient id="right" x1="1" y1="0" x2="0" y2="0">{clothStops()}</LinearGradient>
      <LinearGradient id="glow" x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor="#ffb199" /><Stop offset="1" stopColor={THEME.primary} />
      </LinearGradient>
      <LinearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor={THEME.background} stopOpacity="0.45" />
        <Stop offset="0.3" stopColor={THEME.background} stopOpacity="0" />
        <Stop offset="0.6" stopColor={THEME.background} stopOpacity="0.1" />
        <Stop offset="1" stopColor={THEME.background} stopOpacity="1" />
      </LinearGradient>
    </Defs>
    <Rect width={W} height={H} fill="url(#glow)" />
    {LEFT.map((d) => <Path key={d} d={d} fill="url(#left)" />)}
    {RIGHT.map((d) => <Path key={d} d={d} fill="url(#right)" />)}
    <Rect width={W} height={H} fill="url(#fade)" />
  </Svg>
));

/** Asked before a guest's first adults-only drop. It has to be answered: Android's back button leaves the app. */
export default function AgeQuestion({ visible, first }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="fade" onRequestClose={() => BackHandler.exitApp()} statusBarTranslucent>
      <View style={s.screen}>
        <Curtain />
        <View style={[s.logo, { top: insets.top + rp(14) }]}><Wordmark height={rs(23)} /></View>
        <View style={[s.box, { paddingBottom: insets.bottom + rp(28) }]}>
          <Text style={s.title} accessibilityRole="header">Are you 18 or older?</Text>
          <Text style={s.copy}>{first ? 'This' : 'The next'} drop is for adults only.</Text>
          <TouchableOpacity style={[s.btn, s.btnOn]} onPress={() => answerAdult('yes')} activeOpacity={0.85} accessibilityRole="button">
            <Text style={s.btnText}>Yes, I'm 18 or older</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.btn} onPress={() => answerAdult('no')} activeOpacity={0.85} accessibilityRole="button">
            <Text style={s.btnText}>No, I'm under 18</Text>
          </TouchableOpacity>
          <Text style={s.fine}>
            By choosing yes, you agree to the{' '}
            <Text style={s.link} onPress={() => Linking.openURL(TERMS_URL).catch(() => {})} accessibilityRole="link">Terms</Text>.
          </Text>
        </View>
      </View>
    </Modal>
  );
}

/** Replaces the whole app for a guest who said they're under 18. */
export function AdultsOnlyWall() {
  const insets = useSafeAreaInsets();
  return (
    <View style={[s.screen, s.wall]}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />
      <View style={[s.logo, { top: insets.top + rp(14) }]}><Wordmark height={rs(23)} /></View>
      <View style={s.lock}><Lock size={rs(36)} color={THEME.primary} strokeWidth={2} /></View>
      <Text style={s.title} accessibilityRole="header">{'Anonixx is for\nadults only.'}</Text>
      <Text style={s.copy}>Come back when you're 18.</Text>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, justifyContent: 'flex-end', backgroundColor: THEME.background },
  curtain: { position: 'absolute', top: 0, left: 0 },
  logo: { position: 'absolute', left: rp(20) },
  box: { paddingHorizontal: rp(24) },
  title: { fontFamily: 'Fraunces-SemiBoldItalic', fontSize: rf(32), lineHeight: rf(38), color: '#fff', textAlign: 'center' },
  copy: { marginTop: rp(10), marginBottom: rp(24), fontSize: rf(16), lineHeight: rf(23), color: 'rgba(255,255,255,0.88)', textAlign: 'center' },
  btn: {
    alignItems: 'center', justifyContent: 'center', minHeight: rs(54), marginTop: rp(12), borderRadius: rs(999),
    borderWidth: 2, borderColor: 'rgba(255,255,255,0.55)',
  },
  btnOn: { marginTop: 0, backgroundColor: THEME.primary, borderColor: THEME.primary },
  btnText: { color: '#fff', fontSize: rf(17), fontWeight: '700' },
  fine: { marginTop: rp(16), fontSize: rf(12), lineHeight: rf(18), color: '#a9a9b3', textAlign: 'center' },
  link: { color: THEME.text, textDecorationLine: 'underline' },
  wall: { alignItems: 'center', justifyContent: 'center', padding: rp(32) },
  lock: {
    alignItems: 'center', justifyContent: 'center', width: rs(76), height: rs(76), marginBottom: rp(26),
    borderRadius: rs(24), backgroundColor: 'rgba(255,99,74,0.12)',
  },
});
