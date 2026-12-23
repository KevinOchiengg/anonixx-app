import React, { useEffect, useRef } from 'react';
import {
  Animated, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSelector } from 'react-redux';
import {
  ArrowLeft, Bookmark, BookOpen, ChevronRight, Coins, FileText, Flag, Gift, HelpCircle,
  LayoutList, Lock, MapPin, Palette, Radio, Shield, ShieldAlert, Trash2, Wallet,
} from 'lucide-react-native';
import { rs, rp, rh, SPACING, FONT, RADIUS, HIT_SLOP } from '../../utils/responsive';
import { useLogout } from '../../hooks/useLogout';
import { APP_VERSION } from '../../config/app';
import T from '../../utils/theme';

const NavRow = React.memo(({ icon: Icon, label, desc, onPress, danger }) => (
  <TouchableOpacity style={row.wrap} onPress={onPress} activeOpacity={0.75} hitSlop={HIT_SLOP}>
    <View style={[row.iconBox, danger && row.iconBoxDanger]}>
      <Icon size={rs(18)} color={danger ? T.danger : T.primary} strokeWidth={2} />
    </View>
    <View style={row.body}>
      <Text style={[row.label, danger && row.labelDanger]}>{label}</Text>
      {desc ? <Text style={row.desc}>{desc}</Text> : null}
    </View>
    <ChevronRight size={rs(15)} color={danger ? T.danger : T.textMuted} />
  </TouchableOpacity>
));

const Section = React.memo(({ title, rows }) => (
  <View style={sec.wrap}>
    <Text style={sec.title}>{title}</Text>
    <View style={sec.card}>
      {rows.map((r, i) => (
        <View key={r.label}>
          {i > 0 && <View style={sec.divider} />}
          <NavRow {...r} />
        </View>
      ))}
    </View>
  </View>
));

export default function SettingsScreen({ navigation }) {
  const insets            = useSafeAreaInsets();
  const { confirmLogout } = useLogout(navigation);
  const user              = useSelector((state) => state.auth.user);
  const balance           = useSelector((state) => state.coins.balance);

  const fadeAnim  = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(rh(18))).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim,  { toValue: 1, duration: 420, delay: 60, useNativeDriver: true }),
      Animated.timing(slideAnim, { toValue: 0, duration: 420, delay: 60, useNativeDriver: true }),
    ]).start();
  }, []);

  const go = (screen, params) => () => navigation.navigate(screen, params);

  // Same groups as the website's menu (Web/components/SettingsPage.tsx).
  const sections = [
    { title: 'Wallet', rows: [
      { icon: Coins, label: 'Coins & Premium', desc: `${balance || 0} coins${user?.is_premium ? ' · Premium' : ''}`, onPress: go('Coins') },
      { icon: Wallet, label: 'Earnings', desc: 'Views and earnings', onPress: go('Dashboard') },
      { icon: Radio, label: 'Live earnings', desc: 'What your lives made, and payouts', onPress: go('LiveEarnings') },
      { icon: Gift, label: 'Invite friends', desc: 'Earn coins for every friend who joins', onPress: go('Referral') },
    ] },
    { title: 'Your posts', rows: [
      { icon: LayoutList, label: 'My posts', desc: 'Views, edits and boosts', onPress: go('MyPosts') },
      { icon: Bookmark, label: 'Saved posts', onPress: go('SavedDrops') },
      { icon: Palette, label: 'Your Room', desc: "Theme, privacy, and who's inside", onPress: go('Main', { screen: 'Messages', params: { screen: 'ChatProfileSetup' } }) },
    ] },
    user?.is_admin && { title: 'Admin', rows: [
      { icon: Shield, label: 'Admin panel', desc: 'Users, moderation, revenue', onPress: go('AdminDashboard') },
    ] },
    { title: 'Privacy and safety', rows: [
      { icon: Lock, label: 'Email & password', onPress: go('ChangePassword') },
      { icon: MapPin, label: 'Feed location', desc: 'Lean your feed toward people nearby', onPress: go('FeedLocation') },
      { icon: ShieldAlert, label: 'Blocked people', onPress: go('BlockList') },
      { icon: Flag, label: 'Flagged posts', desc: 'See what was reported or hidden', onPress: go('ModerationHistory') },
    ] },
    { title: 'Help', rows: [
      { icon: HelpCircle, label: 'Support', desc: 'Message us. We reply here.', onPress: go('SupportChat') },
    ] },
    { title: 'Legal', rows: [
      { icon: FileText, label: 'Terms of Service', onPress: go('Legal', { type: 'terms' }) },
      { icon: Lock, label: 'Privacy Policy', onPress: go('Legal', { type: 'privacy' }) },
      { icon: BookOpen, label: 'Community Guidelines', onPress: go('Legal', { type: 'guidelines' }) },
    ] },
    { title: 'Account', rows: [
      { icon: Trash2, label: 'Delete account', desc: 'Erase your account and everything in it', onPress: go('DeleteAccount'), danger: true },
    ] },
  ].filter(Boolean);

  return (
    <View style={[styles.safe, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn} hitSlop={HIT_SLOP}>
          <ArrowLeft size={rs(20)} color={T.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Settings</Text>
        <View style={styles.backBtn} />
      </View>

      <Animated.ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + rh(40) }]}
        style={{ opacity: fadeAnim, transform: [{ translateY: slideAnim }] }}
      >
        {sections.map((s) => <Section key={s.title} {...s} />)}

        <View style={styles.logoutWrap}>
          <TouchableOpacity style={styles.logoutBtn} onPress={confirmLogout} activeOpacity={0.85}>
            <Text style={styles.logoutText}>Log Out</Text>
          </TouchableOpacity>
          <Text style={styles.footer}>Anonixx {APP_VERSION}</Text>
        </View>
      </Animated.ScrollView>
    </View>
  );
}

const row = StyleSheet.create({
  wrap: {
    flexDirection:     'row',
    alignItems:        'center',
    paddingVertical:   rp(13),
    paddingHorizontal: SPACING.md,
    gap:               SPACING.sm,
  },
  iconBox: {
    width:           rs(34),
    height:          rs(34),
    borderRadius:    rs(10),
    backgroundColor: T.surfaceAlt,
    alignItems:      'center',
    justifyContent:  'center',
    flexShrink:      0,
  },
  iconBoxDanger:  { backgroundColor: 'rgba(239,68,68,0.10)' },
  body:           { flex: 1, gap: rp(2) },
  label:          { fontSize: FONT.sm, fontWeight: '600', color: T.text },
  labelDanger:    { color: T.danger },
  desc:           { fontSize: rs(12), color: T.textSecondary },
});

const sec = StyleSheet.create({
  wrap:    { marginBottom: SPACING.md, paddingHorizontal: SPACING.md },
  title: {
    fontSize:      rs(11),
    fontWeight:    '700',
    color:         T.textMuted,
    textTransform: 'uppercase',
    letterSpacing: rp(0.9),
    marginBottom:  rp(8),
    paddingLeft:   rp(4),
  },
  card: {
    backgroundColor: T.surface,
    borderRadius:    RADIUS.lg,
    borderWidth:     1,
    borderColor:     T.border,
    overflow:        'hidden',
  },
  divider: {
    height:          1,
    backgroundColor: T.border,
    marginLeft:      rs(34) + SPACING.sm + SPACING.md,
  },
});

const styles = StyleSheet.create({
  safe:        { flex: 1, backgroundColor: 'transparent' },
  header: {
    flexDirection:     'row',
    alignItems:        'center',
    justifyContent:    'space-between',
    paddingHorizontal: SPACING.md,
    paddingVertical:   rp(12),
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.06)',
  },
  backBtn: {
    width:           rs(36),
    height:          rs(36),
    alignItems:      'center',
    justifyContent:  'center',
    borderRadius:    rs(18),
    backgroundColor: 'rgba(255,255,255,0.04)',
  },
  headerTitle: { fontSize: FONT.md, fontWeight: '700', color: T.text },
  content:     { paddingTop: SPACING.lg },
  logoutWrap: {
    paddingHorizontal: SPACING.md,
    alignItems:        'center',
    gap:               SPACING.md,
    marginTop:         SPACING.sm,
  },
  logoutBtn: {
    width:           '100%',
    paddingVertical: rp(14),
    borderRadius:    RADIUS.lg,
    borderWidth:     1,
    borderColor:     'rgba(239,68,68,0.30)',
    backgroundColor: 'rgba(239,68,68,0.08)',
    alignItems:      'center',
  },
  logoutText: { fontSize: FONT.md, fontWeight: '700', color: T.danger, letterSpacing: rp(0.3) },
  footer:     { fontSize: rs(11), color: T.textMuted, textAlign: 'center', fontStyle: 'italic' },
});
