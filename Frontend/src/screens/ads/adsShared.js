/** Labels, helpers and styles shared by the Ads Manager screens (web twin: Web/lib/adsManager.ts). */
import { StyleSheet } from 'react-native';
import { rf, rs, SPACING, RADIUS } from '../../utils/responsive';
import T from '../../utils/theme';

export const METHOD_LABEL = {
  stripe: 'Card', paystack: 'Card or mobile money', paypal: 'PayPal', mpesa: 'M-Pesa', bank: 'Bank transfer',
};

export const STATUS_LABEL = {
  unpaid: 'Not paid', pending_review: 'In review', approved: 'Running', rejected: 'Not approved', ended: 'Stopped', finished: 'Budget used',
};

export const usd = (n) => `$${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const reachFor = (budget, rate) => (rate > 0 ? Math.floor((budget / rate) * 1000) : 0);

export const am = StyleSheet.create({
  card: { padding: SPACING.md, borderRadius: RADIUS.lg, backgroundColor: T.surface, borderWidth: 1, borderColor: T.border, gap: SPACING.sm },
  title: { color: T.text, fontSize: rf(17), fontFamily: 'DMSans-Bold' },
  label: { color: T.text, fontSize: rf(14), fontFamily: 'DMSans-Bold' },
  hint: { color: T.textSecondary, fontSize: rf(12), lineHeight: rf(17) },
  body: { color: T.textSecondary, fontSize: rf(14), lineHeight: rf(20) },
  input: { color: T.text, fontSize: rf(15), padding: SPACING.sm, borderRadius: RADIUS.md, backgroundColor: T.surfaceAlt, borderWidth: 1, borderColor: T.border },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs },
  chip: { minHeight: rs(34), paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, justifyContent: 'center', backgroundColor: T.surfaceAlt, borderWidth: 1, borderColor: T.border },
  chipOn: { backgroundColor: T.primaryDim, borderColor: T.primary },
  chipText: { color: T.text, fontSize: rf(13), fontFamily: 'DMSans-SemiBold' },
  chipTextOn: { color: T.primary },
  primary: { height: rs(46), borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: T.primary, paddingHorizontal: SPACING.lg },
  primaryText: { color: '#fff', fontSize: rf(15), fontFamily: 'DMSans-Bold' },
  ghost: { height: rs(40), borderRadius: 999, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: T.border, paddingHorizontal: SPACING.md },
  ghostText: { color: T.text, fontSize: rf(13), fontFamily: 'DMSans-Bold' },
  err: { color: T.danger, fontSize: rf(13) },
  note: { color: T.text, fontSize: rf(13), lineHeight: rf(19), padding: SPACING.sm, borderRadius: RADIUS.md, backgroundColor: T.surfaceAlt, overflow: 'hidden' },
  noteBad: { color: '#fca5a5', backgroundColor: 'rgba(239,68,68,0.12)' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs, alignItems: 'center' },
  file: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: SPACING.sm, borderRadius: RADIUS.md, borderWidth: 1, borderStyle: 'dashed', borderColor: T.borderStrong, backgroundColor: T.surfaceAlt },
  fileText: { flex: 1, color: T.textSecondary, fontSize: rf(13) },
});
