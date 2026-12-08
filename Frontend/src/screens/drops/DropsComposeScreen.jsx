/** Compose a drop. Hookups use the guided flow (GuidedConfession.jsx); a general confession is words,
 * with the sound that fits them picked as they type. Admins post from the Post Studio. */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, ActivityIndicator, Keyboard, KeyboardAvoidingView,
  ScrollView, Animated,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useDispatch } from 'react-redux';
import { ChevronLeft, Send, VenusAndMars, MessageSquareLock } from 'lucide-react-native';
import SoundPick, { NO_CHOICE, soundFields } from '../../components/drops/SoundPick';
import { countryHeader } from '../../utils/country';
import GuidedConfession, { GUIDED_SAVE_KEY } from '../../components/drops/GuidedConfession';
import { alpha } from '../../components/feed/ConfessionCard';
import { CARD_INTENTS } from '../../components/drops/DropCardRenderer';
import { rs, rf, rp, SPACING, FONT, RADIUS, BUTTON_HEIGHT, HIT_SLOP } from '../../utils/responsive';
import { useToast } from '../../components/ui/Toast';
import { useAuth } from '../../context/AuthContext';
import { API_BASE_URL } from '../../config/api';
import { fetchBalance } from '../../store/slices/coinsSlice';
import T from '../../utils/theme';
import { backToMain } from '../../utils/backToMain';

const MAX_CHARS = 900;
const DRAFT_KEY = 'anonixx.drops.draft.v1';
// Must match DROP_POST_COST in Backend/app/api/v1/drops.py — hookups only, confessions post free.
const POST_COST = 3;
const INTENT = 'skeleton-in-the-closet';

function KindChooser({ onPick, onBack }) {
  return (
    <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}>
      <View style={s.header}>
        <TouchableOpacity onPress={onBack} hitSlop={HIT_SLOP}>
          <ChevronLeft size={rs(24)} color={T.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Drop</Text>
        <View style={{ width: rs(24) }} />
      </View>
      <View style={s.kindWrap}>
        <Text style={s.kindTitle}>What are you dropping tonight?</Text>
        <Text style={s.kindLead}>Either way, nobody sees who you are.</Text>
        <TouchableOpacity style={s.kindCard} activeOpacity={0.85} onPress={() => onPick('hookup')}>
          <View style={s.kindIcon}><VenusAndMars size={rs(20)} color={T.primary} /></View>
          <View style={{ flex: 1, gap: rp(4) }}>
            <Text style={s.kindCardTitle}>Hookup confession</Text>
            <Text style={s.kindCardSub}>Who you are, who you want, when. The right one knocks.</Text>
            <View style={s.kindTags}>
              <Text style={s.kindTag}>18+</Text>
              <Text style={s.kindTag}>{POST_COST} coins</Text>
              <Text style={s.kindTag}>Link up on</Text>
            </View>
          </View>
        </TouchableOpacity>
        <TouchableOpacity style={s.kindCard} activeOpacity={0.85} onPress={() => onPick('confession')}>
          <View style={s.kindIcon}><MessageSquareLock size={rs(20)} color={T.primary} /></View>
          <View style={{ flex: 1, gap: rp(4) }}>
            <Text style={s.kindCardTitle}>General Confession</Text>
            <Text style={s.kindCardSub}>The thing you can't say out loud. Never traced back to you.</Text>
            <View style={s.kindTags}>
              <Text style={s.kindTag}>Free</Text>
              <Text style={s.kindTag}>Text</Text>
            </View>
          </View>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

export default function DropsComposeScreen({ navigation, route }) {
  const { showToast } = useToast();
  const dispatch = useDispatch();
  const { isAuthenticated, user } = useAuth();
  const isAdmin = !!user?.is_admin;

  // Admins post from the Post Studio.
  useEffect(() => {
    if (isAdmin) navigation.replace('Studio');
  }, [isAdmin, navigation]);

  // Fresh balance so the hookup cost isn't showing stale numbers.
  useEffect(() => {
    dispatch(fetchBalance());
  }, [dispatch]);

  // Guests go to Login.
  useFocusEffect(
    useCallback(() => {
      if (!isAuthenticated) navigation.navigate('AuthNav', { screen: 'Login' });
    }, [isAuthenticated, navigation])
  );

  const inspiredByPostId = route?.params?.inspiredByPostId || null;
  const [text, setText] = useState(route?.params?.initialText || '');
  const [kind, setKind] = useState(null); // null (choosing) | 'hookup' | 'confession'
  const [sound, setSound] = useState(NO_CHOICE);
  const [loading, setLoading] = useState(false);
  // A saved draft is offered back (continue or discard), never restored silently.
  const [showUnsentBanner, setShowUnsentBanner] = useState(false);

  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 320, useNativeDriver: true }).start();
  }, [fade]);

  // Bring back an unsent confession, or reopen a half-done hookup.
  useEffect(() => {
    (async () => {
      try {
        const d = JSON.parse((await AsyncStorage.getItem(DRAFT_KEY)) || 'null');
        if (typeof d?.text === 'string' && d.text.trim()) {
          setText(d.text.slice(0, MAX_CHARS));
          setShowUnsentBanner(true);
          setKind((k) => k || 'confession');
          return;
        }
        const guided = await AsyncStorage.getItem(GUIDED_SAVE_KEY);
        if (guided && JSON.parse(guided)?.started) setKind((k) => k || 'hookup');
      } catch { /* storage unavailable or corrupt draft */ }
    })();
  }, []);

  useEffect(() => {
    const t = setTimeout(() => { AsyncStorage.setItem(DRAFT_KEY, JSON.stringify({ text })).catch(() => {}); }, 400);
    return () => clearTimeout(t);
  }, [text]);

  const handleDiscardDraft = useCallback(async () => {
    setText('');
    setShowUnsentBanner(false);
    try { await AsyncStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
    showToast({ type: 'info', message: 'Unsent layer cleared.' });
  }, [showToast]);

  const body = text.trim();
  const handleDrop = useCallback(async () => {
    if (!body) {
      showToast({ type: 'warning', message: 'Write something first.' });
      return;
    }
    setLoading(true);
    try {
      const token = await AsyncStorage.getItem('token');
      const res = await fetch(`${API_BASE_URL}/api/v1/drops`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...countryHeader(),   // where its author is, for local-first feeds
        },
        body: JSON.stringify({
          kind: 'confession',
          confession: body,
          theme: 'desire',
          intent: INTENT,
          mood_tag: CARD_INTENTS[INTENT]?.moodTag || 'longing',
          intensity: 'heavy',
          font_style: 'classic',
          publisher_opt_in: false,
          ...soundFields(sound),
          ...(inspiredByPostId ? { inspired_by_post_id: inspiredByPostId } : {}),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.detail || `Server error ${res.status}`);
      }
      await AsyncStorage.removeItem(DRAFT_KEY);
      setText('');
      Keyboard.dismiss();
      showToast({ type: 'success', title: 'Dropped.', message: 'The quiet just got louder.' });
      backToMain(navigation, { refreshFeed: true });
    } catch (err) {
      showToast({ type: 'error', message: err?.message || 'Could not drop it. Try again.' });
    } finally {
      setLoading(false);
    }
  }, [body, sound, inspiredByPostId, navigation, showToast]);

  if (isAdmin) return null;
  if (!kind) return <KindChooser onPick={setKind} onBack={() => navigation.goBack()} />;
  if (kind === 'hookup') return <GuidedConfession navigation={navigation} onBack={() => setKind(null)} />;

  const remaining = MAX_CHARS - text.length;
  const remColor = remaining <= 20 ? (remaining <= 0 ? T.danger : T.warn) : T.textMute;

  return (
    <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <View style={s.header}>
          <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={HIT_SLOP}>
            <ChevronLeft size={rs(24)} color={T.text} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setKind(null)} hitSlop={HIT_SLOP}>
            <Text style={s.kindSwitch}>General Confession · change</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => navigation.navigate('WhatsAppSend', { text })} hitSlop={HIT_SLOP}>
            <Send size={rs(20)} color={T.text} />
          </TouchableOpacity>
        </View>

        <ScrollView style={{ flex: 1 }} contentContainerStyle={s.scrollContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {showUnsentBanner && (
            <View style={s.unsentBanner}>
              <Text style={s.unsentTitle}>You almost sent this to them…</Text>
              <Text style={s.unsentSub}>Still here. Still waiting to be sent.</Text>
              <View style={s.unsentActions}>
                <TouchableOpacity style={[s.unsentBtn, s.unsentBtnPrimary]} onPress={() => setShowUnsentBanner(false)} hitSlop={HIT_SLOP} activeOpacity={0.85}>
                  <Text style={s.unsentBtnPrimaryText}>Continue</Text>
                </TouchableOpacity>
                <TouchableOpacity style={s.unsentBtn} onPress={handleDiscardDraft} hitSlop={HIT_SLOP} activeOpacity={0.85}>
                  <Text style={s.unsentBtnText}>Discard</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {!text && <Text style={s.composeGuide}>Say what you can't say out loud — nobody will know it's you.</Text>}

          <Animated.View style={[s.cardWrap, { opacity: fade }]}>
            <View style={s.plainCard}>
              <LinearGradient pointerEvents="none" colors={[alpha(T.primary, 0.14), 'transparent']} start={{ x: 0, y: 0 }} end={{ x: 0.8, y: 0.8 }} style={StyleSheet.absoluteFill} />
              <TextInput
                style={s.plainInput}
                value={text}
                onChangeText={setText}
                placeholder="Say what you can't say out loud."
                placeholderTextColor={T.textMute}
                maxLength={MAX_CHARS}
                multiline
                textAlignVertical="top"
              />
              <View style={s.plainSound}>
                <SoundPick text={text} kind="confession" value={sound} onChange={setSound} />
              </View>
            </View>
          </Animated.View>

          <View style={s.cardMetaRow}>
            <Text style={[s.remaining, { color: remColor }]}>{remaining}</Text>
          </View>

          <TouchableOpacity style={[s.dropBtn, (!body || loading) && s.dropBtnDisabled]} onPress={handleDrop} disabled={!body || loading} activeOpacity={0.85}>
            {loading ? <ActivityIndicator color="#fff" size="small" /> : <Text style={s.dropBtnText}>Drop it  ↗</Text>}
          </TouchableOpacity>

          <Text style={s.footerNote}>Your identity stays hidden. Always.</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  header: {
    flexDirection:     'row',
    alignItems:        'center',
    justifyContent:    'space-between',
    paddingHorizontal: SPACING.md,
    paddingVertical:   SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
  },
  headerTitle: { color: T.text, fontSize: FONT.md, fontFamily: 'DMSans-Bold' },
  kindWrap: { flex: 1, padding: rp(20), gap: rp(14), justifyContent: 'center' },
  kindTitle: { fontSize: FONT.xl || FONT.lg, fontWeight: '800', color: T.text },
  kindLead: { fontSize: FONT.sm, color: T.textSecondary, marginBottom: rp(6) },
  kindCard: {
    flexDirection: 'row', gap: rp(14), alignItems: 'flex-start',
    borderWidth: 1, borderColor: T.borderStrong, backgroundColor: T.surface,
    borderRadius: RADIUS.lg, padding: rp(18),
  },
  kindIcon: {
    width: rs(40), height: rs(40), borderRadius: rs(20), alignItems: 'center', justifyContent: 'center',
    backgroundColor: T.primaryDim, borderWidth: 1, borderColor: T.primaryBorder,
  },
  kindCardTitle: { fontSize: FONT.md, fontWeight: '800', color: T.text },
  kindCardSub: { fontSize: FONT.sm, color: T.textSecondary, lineHeight: rs(20) },
  kindTags: { flexDirection: 'row', flexWrap: 'wrap', gap: rp(6), marginTop: rp(4) },
  kindTag: {
    fontSize: rf(11), fontWeight: '700', color: T.primary, overflow: 'hidden',
    backgroundColor: T.primaryTint, borderRadius: rs(10), paddingHorizontal: rp(8), paddingVertical: rp(3),
  },
  kindSwitch: { fontSize: FONT.sm, fontWeight: '700', color: T.text },
  scrollContent: {
    paddingHorizontal: SPACING.md,
    paddingTop:        SPACING.md,
    paddingBottom:     SPACING.xl,
  },
  unsentBanner: {
    backgroundColor:   'rgba(255,99,74,0.06)',
    borderColor:       'rgba(255,99,74,0.25)',
    borderWidth:       1,
    borderRadius:      RADIUS.md,
    paddingHorizontal: rp(14),
    paddingVertical:   rp(12),
    marginBottom:      SPACING.md,
  },
  unsentTitle: {
    fontFamily:    'PlayfairDisplay-Italic',
    fontSize:      rf(16),
    color:         T.text,
    letterSpacing: 0.3,
    lineHeight:    rf(24),
  },
  unsentSub: {
    fontFamily:    'DMSans-Italic',
    fontSize:      rf(12),
    color:         T.textSec,
    letterSpacing: 0.3,
    marginTop:     rp(4),
  },
  unsentActions: {
    flexDirection: 'row',
    gap:           SPACING.sm,
    marginTop:     rp(12),
  },
  unsentBtn: {
    paddingHorizontal: rp(14),
    paddingVertical:   rp(8),
    borderRadius:      RADIUS.full,
    borderWidth:       1,
    borderColor:       T.border,
  },
  unsentBtnPrimary: {
    borderColor:     T.primary,
    backgroundColor: 'rgba(255,99,74,0.12)',
  },
  unsentBtnPrimaryText: {
    fontFamily:    'DMSans-Bold',
    fontSize:      rf(12),
    color:         T.primary,
    letterSpacing: 0.5,
  },
  unsentBtnText: {
    fontFamily:    'DMSans-Regular',
    fontSize:      rf(12),
    color:         T.textSec,
    letterSpacing: 0.5,
  },
  composeGuide: {
    fontFamily:    'PlayfairDisplay-Italic',
    fontSize:      rf(14),
    color:         T.textSec,
    lineHeight:    rf(20),
    letterSpacing: 0.2,
    marginBottom:  SPACING.sm,
  },
  cardWrap: {
    borderRadius: rs(16),
    overflow:     'hidden',
    marginBottom: SPACING.md,
    shadowColor:  '#000',
    shadowOffset: { width: 0, height: rs(12) },
    shadowOpacity:0.4,
    shadowRadius: rs(28),
    elevation:    10,
  },
  plainCard: { overflow: 'hidden', borderRadius: RADIUS.lg, borderWidth: 1, borderColor: alpha(T.primary, 0.28), backgroundColor: T.surfaceDark, padding: rp(16) },
  plainSound: { marginTop: SPACING.sm },
  plainInput: { minHeight: rs(150), color: T.text, fontFamily: 'PlayfairDisplay-Italic', fontSize: FONT.lg, lineHeight: rf(28) },
  cardMetaRow: {
    flexDirection:  'row',
    justifyContent: 'flex-end',
    alignItems:     'center',
    marginBottom:   SPACING.sm,
  },
  remaining: { fontSize: rf(12), fontWeight: '600' },
  dropBtn: {
    height:          BUTTON_HEIGHT,
    borderRadius:    RADIUS.md,
    backgroundColor: T.primary,
    alignItems:      'center',
    justifyContent:  'center',
    shadowColor:     T.primary,
    shadowOffset:    { width: 0, height: rs(4) },
    shadowOpacity:   0.45,
    shadowRadius:    rs(14),
    elevation:       6,
  },
  dropBtnDisabled: { opacity: 0.38 },
  dropBtnText: {
    fontFamily:    'DMSans-Bold',
    fontSize:      FONT.md,
    color:         '#fff',
    letterSpacing: 0.5,
  },
  footerNote: {
    fontFamily:    'DMSans-Italic',
    fontSize:      rf(11),
    color:         T.textMute,
    textAlign:     'center',
    marginTop:     SPACING.md,
    letterSpacing: 0.5,
  },
});
