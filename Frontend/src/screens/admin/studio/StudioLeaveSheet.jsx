/** Leaving a half-made drop in Post Studio: Discard or Save draft. Tapping outside keeps editing. */
import React from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FileText, Trash2 } from 'lucide-react-native';
import { THEME } from '../../../utils/theme';

function Row({ icon, label, danger, disabled, onPress }) {
  return (
    <TouchableOpacity style={[s.row, disabled && s.off]} onPress={onPress} disabled={disabled} activeOpacity={0.7} accessibilityRole="button">
      <View style={[s.tile, danger && s.tileDanger]}>{icon}</View>
      <Text style={[s.rowText, danger && { color: THEME.danger }]}>{label}</Text>
    </TouchableOpacity>
  );
}

export default function StudioLeaveSheet({ visible, saving, onClose, onDiscard, onSave }) {
  const insets = useSafeAreaInsets();
  const close = () => { if (!saving) onClose(); };
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close} statusBarTranslucent>
      <Pressable style={s.backdrop} onPress={close}>
        <Pressable style={[s.sheet, { paddingBottom: 12 + insets.bottom }]} onPress={() => {}}>
          <View style={s.handle} />
          <Row
            danger disabled={saving} label="Discard" onPress={onDiscard}
            icon={<Trash2 size={20} color={THEME.danger} strokeWidth={2} />}
          />
          <Row
            disabled={saving} label={saving ? 'Saving…' : 'Save draft'} onPress={onSave}
            icon={saving ? <ActivityIndicator size="small" color={THEME.primary} /> : <FileText size={20} color={THEME.primary} strokeWidth={2} />}
          />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: {
    backgroundColor: THEME.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20,
    paddingHorizontal: 12, paddingTop: 8, borderWidth: 1, borderColor: THEME.border,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: THEME.borderStrong, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, paddingHorizontal: 10 },
  off: { opacity: 0.6 },
  tile: {
    width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,99,74,0.12)',
  },
  tileDanger: { backgroundColor: 'rgba(239,68,68,0.12)' },
  rowText: { color: THEME.text, fontSize: 16, fontFamily: 'DMSans-SemiBold' },
});
