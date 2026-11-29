/** Guests, every few drops (the feed decides when): the 18+ heads up that leads to sign-up.
 * Same card as Web/components/AdultWelcome.tsx. */
import React from 'react';
import { Modal, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { THEME } from '../../utils/theme';
import { rf, rp, rs } from '../../utils/responsive';

export default function HeadsUp({ visible, onJoin, onSignIn, onClose }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={s.back}>
        <View style={s.box}>
          <Text style={s.kicker}>Heads up!</Text>
          <Text style={s.title}>Grown-ups only</Text>
          <View style={s.pill}><Text style={s.pillText}>100% anonymous</Text></View>
          <Text style={s.copy}>
            No names, no faces, no small talk. People here say exactly what they want, and{' '}
            <Text style={s.em}>nobody knows it's them</Text>.
          </Text>
          <TouchableOpacity style={[s.btn, s.btnOn]} onPress={onJoin} activeOpacity={0.85}>
            <Text style={s.btnText}>I'm 18+, join for free</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.btn} onPress={onSignIn} activeOpacity={0.85}>
            <Text style={s.btnText}>Sign in</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={onClose} hitSlop={12}>
            <Text style={s.later}>Not now</Text>
          </TouchableOpacity>
          <Text style={s.fine}>By continuing you confirm you're 18 or older and agree to the Terms.</Text>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  back: { flex: 1, justifyContent: 'center', padding: rp(24), backgroundColor: 'rgba(7,10,17,0.96)' },
  box: { alignItems: 'center', gap: rp(14) },
  kicker: { color: THEME.primary, fontSize: rf(34), fontWeight: '800' },
  title: { color: THEME.text, fontSize: rf(28), fontStyle: 'italic', fontFamily: Platform.OS === 'ios' ? 'Georgia' : 'serif', textAlign: 'center' },
  pill: { paddingHorizontal: rp(20), paddingVertical: rp(8), borderRadius: rs(999), borderWidth: 2, borderStyle: 'dotted', borderColor: 'rgba(255,255,255,0.7)' },
  pillText: { color: THEME.text, fontSize: rf(15), fontWeight: '800' },
  copy: { color: 'rgba(255,255,255,0.88)', fontSize: rf(16), lineHeight: rf(24), textAlign: 'center' },
  em: { color: THEME.primary, fontWeight: '800' },
  btn: {
    alignSelf: 'stretch', alignItems: 'center', paddingVertical: rp(15), borderRadius: rs(999),
    borderWidth: 2, borderColor: 'rgba(255,255,255,0.85)',
  },
  btnOn: { backgroundColor: THEME.primary, borderColor: THEME.primary },
  btnText: { color: '#fff', fontSize: rf(16), fontWeight: '800' },
  later: { color: 'rgba(255,255,255,0.7)', fontSize: rf(15), fontWeight: '600', paddingVertical: rp(4) },
  fine: { color: 'rgba(255,255,255,0.55)', fontSize: rf(12), textAlign: 'center' },
});
