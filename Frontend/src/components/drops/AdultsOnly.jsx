/** A linked 18+ drop: sign in or confirm age, then it opens. Same card as Web/components/RestrictedDrop.tsx. */
import React from 'react';
import { Modal, Pressable, Text, TouchableOpacity, View, StyleSheet, Platform } from 'react-native';
import { Lock } from 'lucide-react-native';

import AgeGate from './AgeGate';
import { THEME } from '../../utils/theme';
import { rf, rp, rs } from '../../utils/responsive';

export default function AdultsOnly({ mode, onSignIn, onVerified, onClose }) {
  return (
    <Modal visible={!!mode} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose}>
        <Pressable style={s.card} onPress={() => {}}>
          <View style={s.icon}><Lock size={rs(26)} color={THEME.primary} strokeWidth={2} /></View>
          <Text style={s.title}>Behind closed doors.</Text>
          {mode === 'guest' ? (
            <>
              <Text style={s.body}>This confession is 18+. Sign in to read it.</Text>
              <TouchableOpacity style={s.cta} onPress={onSignIn} activeOpacity={0.85}>
                <Text style={s.ctaText}>Sign in</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={onClose} hitSlop={12}><Text style={s.later}>Not now</Text></TouchableOpacity>
            </>
          ) : (
            <View style={{ alignSelf: 'stretch' }}><AgeGate onDone={onVerified} /></View>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', padding: rp(20), backgroundColor: 'rgba(0,0,0,0.72)' },
  card: {
    alignItems: 'center', gap: rp(10), padding: rp(24), borderRadius: rs(22),
    backgroundColor: THEME.surface, borderWidth: 1, borderColor: 'rgba(255,99,74,0.3)',
  },
  icon: { width: rs(58), height: rs(58), borderRadius: rs(29), alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,99,74,0.12)' },
  title: { color: THEME.text, fontSize: rf(24), fontStyle: 'italic', fontFamily: Platform.OS === 'ios' ? 'Georgia' : 'serif', textAlign: 'center' },
  body: { color: THEME.textSecondary, fontSize: rf(14), textAlign: 'center' },
  cta: { alignSelf: 'stretch', alignItems: 'center', marginTop: rp(6), paddingVertical: rp(13), borderRadius: rs(24), backgroundColor: THEME.primary },
  ctaText: { color: '#fff', fontSize: rf(15), fontWeight: '800' },
  later: { color: THEME.textSecondary, fontSize: rf(13), marginTop: rp(4) },
});
