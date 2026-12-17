import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, TextInput } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ArrowLeft, Check } from 'lucide-react-native';

import { rs, rp, rf, SPACING, FONT, RADIUS, HIT_SLOP } from '../../utils/responsive';
import { API_BASE_URL } from '../../config/api';
import T from '../../utils/theme';

// Authenticated fetch against /api/v1. Resolves to { ok, status, data }.
export async function apiFetch(path, { method = 'GET', body } = {}) {
  const token = await AsyncStorage.getItem('token');
  const res = await fetch(`${API_BASE_URL}/api/v1${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  return { ok: res.ok, status: res.status, data };
}

export const AdminHeader = ({ title, sub, onBack, right }) => (
  <View style={a.header}>
    <TouchableOpacity onPress={onBack} hitSlop={HIT_SLOP} style={a.backBtn} accessibilityLabel="Back">
      <ArrowLeft size={rs(20)} color={T.text} />
    </TouchableOpacity>
    <View style={{ flex: 1 }}>
      <Text style={a.headerTitle} numberOfLines={1}>{title}</Text>
      {sub ? <Text style={a.headerSub} numberOfLines={2}>{sub}</Text> : null}
    </View>
    {right ? <View>{right}</View> : null}
  </View>
);

/** Empty list: a calm "nothing to do" instead of a blank space. Web twin: AllClear in Web/components/admin/bits.tsx. */
export const AllClear = ({ text = 'Nothing waiting. All clear.' }) => (
  <View style={a.allClear} accessibilityRole="text">
    <View style={a.allClearIc}><Check size={rs(22)} color="#34d399" strokeWidth={2.4} /></View>
    <Text style={a.allClearText}>{text}</Text>
  </View>
);

/** Prev / Page n of N / Next. Type a page number to jump. Web twin: Pager in Web/components/admin/bits.tsx. */
export function AdminPager({ skip, limit, total, onSkip }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  const page = Math.floor(skip / limit) + 1;
  const [draft, setDraft] = useState(String(page));
  useEffect(() => setDraft(String(page)), [page]);
  if (total <= limit) return null;
  const go = (p) => onSkip((Math.min(pages, Math.max(1, p)) - 1) * limit);
  const jump = () => { const n = parseInt(draft, 10); if (n) go(n); else setDraft(String(page)); };
  const Btn = ({ label, to, off }) => (
    <TouchableOpacity style={[a.pagerBtn, off && { opacity: 0.35 }]} disabled={off} onPress={() => go(to)} hitSlop={HIT_SLOP}>
      <Text style={a.btnText}>{label}</Text>
    </TouchableOpacity>
  );
  return (
    <View style={a.pager}>
      <Btn label="«" to={1} off={page <= 1} />
      <Btn label="Prev" to={page - 1} off={page <= 1} />
      <View style={a.pagerMid}>
        <TextInput style={a.pagerInput} value={draft} keyboardType="number-pad" returnKeyType="go" selectTextOnFocus
          onChangeText={(t) => setDraft(t.replace(/\D/g, ''))} onSubmitEditing={jump} onBlur={jump} />
        <Text style={a.cardMeta}>of {pages.toLocaleString()}</Text>
      </View>
      <Btn label="Next" to={page + 1} off={page >= pages} />
      <Btn label="»" to={pages} off={page >= pages} />
    </View>
  );
}

export const a = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: rp(12), paddingHorizontal: SPACING.md, paddingTop: rp(8), paddingBottom: rp(8) },
  headerBtn: { padding: rp(4), width: rs(28) },
  backBtn: { width: rs(44), height: rs(44), borderRadius: rs(22), alignItems: 'center', justifyContent: 'center', backgroundColor: T.surface },
  headerTitle: { fontSize: rf(24), color: T.text, fontFamily: 'Fraunces-SemiBoldItalic' },
  headerSub: { fontSize: rf(12), color: T.textSecondary, marginTop: rp(2) },
  allClear: { alignItems: 'center', gap: rp(10), paddingVertical: rs(48), paddingHorizontal: SPACING.md },
  allClearIc: { width: rs(48), height: rs(48), borderRadius: rs(24), alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(16,185,129,0.14)' },
  allClearText: { fontSize: rf(15), color: T.textSecondary, textAlign: 'center' },
  searchRow: {
    flexDirection: 'row', alignItems: 'center', gap: rp(8),
    marginHorizontal: SPACING.md, marginTop: SPACING.sm,
    backgroundColor: T.surface, borderRadius: RADIUS.md, borderWidth: 1, borderColor: T.border,
    paddingHorizontal: rp(12), height: rs(40),
  },
  searchInput: { flex: 1, color: T.text, fontSize: FONT.sm },
  listContent: { padding: SPACING.md, gap: rp(8), paddingBottom: rs(40) },
  emptyText: {
    color: T.textSecondary, fontSize: rf(14), lineHeight: rf(20), textAlign: 'center', marginTop: rs(16),
    paddingVertical: rs(28), paddingHorizontal: SPACING.md, borderRadius: RADIUS.lg, borderWidth: 1, borderStyle: 'dashed', borderColor: T.border,
  },
  card: {
    backgroundColor: T.surface, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: T.border,
    padding: rp(14), gap: rp(8),
  },
  cardTitle: { fontSize: FONT.sm, fontWeight: '700', color: T.text },
  cardBody: { fontSize: FONT.sm, color: T.textSecondary, lineHeight: rf(18) },
  cardMeta: { fontSize: rf(10), color: T.textMuted },
  actionRow: { flexDirection: 'row', gap: rp(8), marginTop: rp(4) },
  btn: {
    flex: 1, height: rs(44), borderRadius: 999, alignItems: 'center', justifyContent: 'center',
    backgroundColor: T.surfaceAlt, borderWidth: 1, borderColor: T.border,
  },
  btnOk: { backgroundColor: 'rgba(16,185,129,0.14)', borderColor: 'rgba(16,185,129,0.45)' },
  btnPrimary: { backgroundColor: T.primary, borderColor: T.primary },
  btnDanger: { backgroundColor: 'rgba(239,68,68,0.12)', borderColor: 'rgba(239,68,68,0.4)' },
  btnText: { fontSize: rf(13), fontFamily: 'DMSans-Bold', color: T.text },
  badge: {
    alignSelf: 'flex-start', borderRadius: RADIUS.full, paddingHorizontal: rp(8), paddingVertical: rp(2),
    backgroundColor: T.surfaceAlt,
  },
  badgeText: { fontSize: rf(10), fontWeight: '700', color: T.textSecondary, textTransform: 'uppercase', letterSpacing: 0.5 },
  pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: rp(8), marginTop: rp(8) },
  pagerBtn: {
    height: rs(34), minWidth: rs(38), paddingHorizontal: rp(10), borderRadius: RADIUS.full, alignItems: 'center', justifyContent: 'center',
    backgroundColor: T.surfaceAlt, borderWidth: 1, borderColor: T.border,
  },
  pagerMid: { flexDirection: 'row', alignItems: 'center', gap: rp(6) },
  pagerInput: {
    width: rs(52), height: rs(34), borderRadius: RADIUS.sm, borderWidth: 1, borderColor: T.border, backgroundColor: T.surface,
    color: T.text, textAlign: 'center', fontSize: FONT.sm, paddingVertical: 0,
  },
});
