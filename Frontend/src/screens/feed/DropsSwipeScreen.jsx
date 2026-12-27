/** The feed: every drop (text, image, video, audio, poll) as a full-screen vertical swipe, with
 * promoted lives and ads mixed in. */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Animated, DeviceEventEmitter, Dimensions, Easing, FlatList, Image, Linking,
  ScrollView, Share, StatusBar, StyleSheet, Text, TouchableOpacity,
  View, useWindowDimensions,
} from 'react-native';
import { Alert } from '../../utils/confirm';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { Gesture, GestureDetector, Pressable as GHPressable } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useDispatch, useSelector } from 'react-redux';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { VideoView, useVideoPlayer } from 'expo-video';
import { useAudioPlayer, useAudioPlayerStatus, setAudioModeAsync } from 'expo-audio';
import { useReconnected } from '../../utils/reconnect';
import {
  Activity, Bookmark, Check, Eye, EyeOff, Heart, Link2, Lock, LockOpen, MapPin, Menu, MessageCircle, MessageSquareMore, Pause, Pencil, Play, Pointer, Search, Share2, ShieldCheck, VolumeX, Music, X,
} from 'lucide-react-native';

import { CommentBottomSheet } from '../../components/feed/CommentBottomSheet';
import AnonProfileSheet from '../../components/connect/AnonProfileSheet';
import { PollCard } from '../../components/feed/DropCard';
import { applyPollVote, sendPollVote } from '../../utils/pollVote';
import ConfessionCard from '../../components/feed/ConfessionCard';
import HamburgerMenu from '../../components/ui/HamburgerMenu';
import AdultsOnly from '../../components/drops/AdultsOnly';
import HeadsUp from '../../components/feed/HeadsUp';
import AgeQuestion from '../../components/feed/AgeQuestion';
import { answerAdult, isAdultDrop, useAdultAnswer } from '../../utils/adultAnswer';
import { useToast } from '../../components/ui/Toast';
import ReportSheet from '../../components/feed/ReportSheet';
import PostMenuSheet from '../../components/feed/PostMenuSheet';
import AdminShareSheet from '../../components/feed/AdminShareSheet';
import { BlurView } from 'expo-blur';
import MediaMark from '../../components/feed/MediaMark';
import { ActionBtn, AnimatedActionBtn, RAIL_TINTS, RailIcon, fadeRail, railOpacity } from '../../components/feed/RailButtons';
import { useLiveCount } from '../../utils/liveCount';
import { QUICK_WHATSAPP, dropShareUrl, myInviteCode, rememberInvite, socialCaption } from '../../utils/shareLink';
import WhatsAppIcon from '../../components/feed/WhatsAppIcon';
import { HeartBursts, useDoubleTapLike } from '../../components/feed/DoubleTapLike';
import { useAuth } from '../../context/AuthContext';
import { API_BASE_URL } from '../../config/api';
import { apiFetch } from '../admin/adminShared';
import { knockIn, linkedChat } from '../../utils/knock';
import { loadKnocked, useKnocked } from '../../utils/knocked';
import { getDeviceId } from '../../utils/deviceId';
import AdDrop, { adHeaders } from '../../components/feed/AdDrop';
import { pickAd } from '../../utils/adPick';
import { rs, rf, rp, FONT, RADIUS, HIT_SLOP } from '../../utils/responsive';
import { THEME } from '../../utils/theme';
import { CARD_INTENTS, CARD_FONT_STYLES, DROP_THEMES } from '../../components/drops/DropCardRenderer';
import VideoOverlays from '../../components/common/VideoOverlays';
import { isTimed } from '../../utils/videoEdit';
import InlineMoreText from '../../components/common/InlineMoreText';
import Wordmark from '../../components/common/Wordmark';
import { AudioWall, SpikyWave } from '../../components/feed/AudioWall';
import { bestMoment } from '../../utils/doodleWall';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { confirm } from '../../utils/confirm';
import { placeHeaders } from '../../utils/country';
import { timeLeft } from '../../config/linkup';
import FitImage, { FitBackdrop } from '../../components/feed/FitImage';
import AuthorAvatar from '../../components/common/AuthorAvatar';
import { videoFills } from '../../utils/mediaFit';
import * as Clipboard from 'expo-clipboard';
import { fetchBalance } from '../../store/slices/coinsSlice';
import LivePromoCard from '../../components/lives/LivePromoCard';
import { livesApi } from '../../utils/lives';
import KnockLabel from '../../components/feed/KnockLabel';

// Taste signals (backend utils/taste.py): fire and forget, never in the way of the feed.
const signal = async (postId, path, body) => {
  try {
    const token = await AsyncStorage.getItem('token');
    const deviceId = await getDeviceId().catch(() => null);
    await fetch(`${API_BASE_URL}/api/v1/drops/${postId}/${path}`, {
      method: 'POST',
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(deviceId ? { 'X-Device-Id': deviceId } : {}),
        ...placeHeaders(),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {}
};

// Slow network: a thin line sweeps out from the middle of the bottom edge, over and over,
// until the video plays again (where the progress line sits).
function BufferLine({ style }) {
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(t, { toValue: 1, duration: 900, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [t]);
  return (
    <Animated.View
      pointerEvents="none"
      style={[ss.bufferLine, style, {
        opacity: t.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0.9, 0.6, 0] }),
        transform: [{ scaleX: t.interpolate({ inputRange: [0, 1], outputRange: [0.05, 1] }) }],
      }]}
    />
  );
}

const sharePost = async (p) => {
  try {
    const r = await Share.share({ message: dropShareUrl(p.id, 'app', await myInviteCode()) });
    if (r?.action !== Share.dismissedAction) signal(p.id, 'share');
  } catch {}
};

// A voice drop as a short video (wall, moving wave, caption) for TikTok, Instagram and Status.
// Instagram and TikTok can't take a caption from another app, so a ready one goes on the clipboard.
const copyCaption = async (p) => {
  try { await Clipboard.setStringAsync(socialCaption(p)); return true; } catch { return false; }
};

const shareVoiceVideo = async (p, toast) => {
  toast({ type: 'info', message: 'Making your video…' });
  try {
    const res = await fetch(`${API_BASE_URL}/api/v1/drops/${p.id}/audiogram`, { method: 'POST' });
    if (!res.ok) throw new Error('audiogram');
    const { url } = await res.json();
    const dest = new File(Paths.cache, `anonixx-${p.id}.mp4`);
    if (dest.exists) dest.delete();
    const file = await File.downloadFileAsync(url, dest);
    if (await copyCaption(p)) toast({ type: 'success', message: 'Caption copied. Paste it in Instagram.' });
    await Sharing.shareAsync(file.uri, { mimeType: 'video/mp4', dialogTitle: 'Share' });
    signal(p.id, 'share');
  } catch {
    toast({ type: 'error', message: "Couldn't make the video. Try again." });
  }
};

// Super admin: a video or photo drop with its caption and an anonixx.com watermark, for posting by hand.
const shareDropFile = async (p, toast) => {
  const video = p.media_type === 'video';
  toast({ type: 'info', message: video ? 'Making your video…' : 'Making your photos…' });
  try {
    const r = await apiFetch(`/drops/${p.id}/share-file`, { method: 'POST' });
    if (!r.ok || !r.data?.urls?.length) throw new Error('share-file');
    if (await copyCaption(p)) toast({ type: 'success', message: 'Caption copied. Paste it in Instagram.' });
    for (const [i, url] of r.data.urls.entries()) {
      const dest = new File(Paths.cache, `anonixx-${p.id}-${i}.${video ? 'mp4' : 'jpg'}`);
      if (dest.exists) dest.delete();
      const file = await File.downloadFileAsync(url, dest);
      await Sharing.shareAsync(file.uri, { mimeType: video ? 'video/mp4' : 'image/jpeg', dialogTitle: 'Share' });
    }
    signal(p.id, 'share');
  } catch {
    toast({ type: 'error', message: video ? "Couldn't make the video. Try again." : "Couldn't make the photos. Try again." });
  }
};

const FEED_AD_FREQUENCY = 9;
// A like, save, share, comments or a long look at a drop is a moment of interest: an offer that fits
// it may come right after, once MOMENT_GAP drops have passed since the last ad. Same as the website.
const MOMENT_GAP = 4;
const MOMENT_DWELL_MS = 8000;
const STATS_EVERY_MS = 15000;
const STATS_AHEAD = 3;
const TOUCH_GRACE_MS = 5000;   // the viewer's own like/save/comment wins over a refresh this long
const calmForAds = (p) => !p || (p.sensitivity !== 'mature' && p.kind !== 'hookup' && p.category !== 'vulnerable');
const notVulnerable = (p) => !p || p.category !== 'vulnerable';
const LIVE_FREQUENCY = 5;

const { width, height } = Dimensions.get('window');


// Mirrors LOCATION_SCOPE_LABELS in DropsFeedScreen.jsx
const LOCATION_SCOPE_LABELS = {
  country: 'Country', county: 'Region', sub_county: 'Area', estate: 'Nearby',
};

// First-run hint: a hand swiping up over the first drop, until the viewer swipes once.
const COACH_KEY = 'anonixx.coach.v1';
const SwipeHint = ({ ready, swiped, top }) => {
  const [show, setShow] = useState(false);
  const fade = useRef(new Animated.Value(0)).current;
  const move = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!ready) return undefined;
    let alive = true;
    let t;
    AsyncStorage.getItem(COACH_KEY).then((seen) => {
      if (!seen && alive) t = setTimeout(() => setShow(true), 1200);
    }).catch(() => {});
    return () => { alive = false; clearTimeout(t); };
  }, [ready]);

  useEffect(() => {
    if (!show) return undefined;
    Animated.timing(fade, { toValue: 1, duration: 300, useNativeDriver: true }).start();
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(move, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }),
      Animated.delay(350),
      Animated.timing(move, { toValue: 0, duration: 0, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [show, fade, move]);

  useEffect(() => {
    if (!swiped || !show) return;
    AsyncStorage.setItem(COACH_KEY, '1').catch(() => {});
    Animated.timing(fade, { toValue: 0, duration: 250, useNativeDriver: true }).start(() => setShow(false));
  }, [swiped, show, fade]);

  if (!show) return null;
  const handY = move.interpolate({ inputRange: [0, 1], outputRange: [rs(12), rs(-12)] });
  const handOpacity = move.interpolate({ inputRange: [0, 0.15, 0.8, 1], outputRange: [0, 1, 1, 0] });
  const trail = move.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0, 1] });
  return (
    <Animated.View pointerEvents="none" style={[sw.hint, { top, opacity: fade }]} accessibilityLiveRegion="polite">
      <View style={sw.hintTrack}>
        <Animated.View style={[sw.hintTrail, { opacity: handOpacity, transform: [{ scaleY: trail }] }]} />
        <Animated.View style={{ opacity: handOpacity, transform: [{ translateY: handY }] }}>
          <Pointer size={rs(22)} color="#fff" strokeWidth={2} />
        </Animated.View>
      </View>
      <Text style={sw.hintText}>Swipe up for more drops</Text>
    </Animated.View>
  );
};

// A guest's first open: one line saying what Anonixx is, until they close it or swipe on.
const WELCOME_KEY = 'anonixx.welcome.v1';
const WelcomeLine = ({ guest, swiped, top }) => {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!guest) { setShow(false); return undefined; }
    let alive = true;
    AsyncStorage.getItem(WELCOME_KEY).then((seen) => { if (!seen && alive) setShow(true); }).catch(() => {});
    return () => { alive = false; };
  }, [guest]);
  const close = useCallback(() => {
    setShow(false);
    AsyncStorage.setItem(WELCOME_KEY, '1').catch(() => {});
  }, []);
  useEffect(() => { if (show && swiped) close(); }, [show, swiped, close]);
  if (!show) return null;
  return (
    <View style={[sw.welcome, { top }]} accessibilityRole="text">
      <Lock size={rs(16)} color={THEME.primary} strokeWidth={2} />
      <Text style={sw.welcomeText}>Anonymous confessions. No names, no faces.</Text>
      <TouchableOpacity onPress={close} style={sw.welcomeClose} hitSlop={HIT_SLOP} accessibilityLabel="Close">
        <X size={rs(16)} color={THEME.textSecondary} strokeWidth={2} />
      </TouchableOpacity>
    </View>
  );
};

const fmtClock = (s) => {
  const t = Math.max(0, Math.round(s || 0));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

// ─── Shared: posts marked Sensitive stay blurred for everyone until tapped (web twin: .mature-veil.veil-soft).
const SensitiveVeil = ({ onPress }) => (
  <TouchableOpacity style={StyleSheet.absoluteFill} onPress={onPress} activeOpacity={0.9} accessibilityRole="button" accessibilityLabel="Sensitive content. Tap to see">
    <BlurView intensity={90} tint="dark" style={[StyleSheet.absoluteFill, ss.veil]}>
      <View style={ss.veilIc}><EyeOff size={26} color="#fff" strokeWidth={2} /></View>
      <Text style={ss.veilTitle}>Sensitive content</Text>
      <Text style={ss.veilTap}>Tap to see</Text>
    </BlurView>
  </TouchableOpacity>
);

// ─── Shared: Link Up button, pinned near the bottom of the slide.
// heart: hookup posts get the 🖤 version.
// cost: what Let In costs this viewer (0 with Premium). Knocking itself is free.
// Official drop carrying an affiliate offer: one labelled link, the disclosure right under it.
const DropOffer = React.memo(({ offer, postId }) => {
  const open = async () => {
    const device = await getDeviceId().catch(() => '');
    Linking.openURL(`${API_BASE_URL}/api/v1/ads/${offer.id}/go?d=${postId}&v=${encodeURIComponent(device || '')}`).catch(() => {});
  };
  return (
    <View style={ss.offerWrap}>
      <TouchableOpacity style={ss.offerBtn} onPress={open} activeOpacity={0.85} accessibilityRole="link">
        <Text style={ss.offerBtnText}>{offer.cta}</Text>
      </TouchableOpacity>
      <Text style={ss.offerNote}>Sponsored · {offer.name}. {offer.disclosure}</Text>
    </View>
  );
});

const LinkUpButton = React.memo(({ id, onPress, name, wide, heart }) => {
  const knocked = useKnocked(id);
  const nav = useNavigation();
  const glow = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (knocked) return undefined;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(glow, { toValue: 1, duration: 1300, useNativeDriver: true }),
      Animated.timing(glow, { toValue: 0, duration: 1300, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [glow, knocked]);
  if (knocked) {
    return (
      <TouchableOpacity
        style={[sw.linkUpWrap, sw.knockedBtn, wide && { alignSelf: 'stretch' }]}
        onPress={() => nav.navigate('UnlockRequestsScreen', { view: 'sent' })}
        activeOpacity={0.85} hitSlop={HIT_SLOP} accessibilityRole="button" accessibilityLabel="Knocked. See your knocks"
      >
        <Check size={rs(16)} color="#fff" strokeWidth={2} />
        <Text style={sw.linkUpBtnText}>Knocked · waiting</Text>
      </TouchableOpacity>
    );
  }
  return (
    <Animated.View style={[sw.linkUpWrap, wide && { alignSelf: 'stretch' }, { transform: [{ scale: glow.interpolate({ inputRange: [0, 1], outputRange: [1, 1.025] }) }] }]}>
      <TouchableOpacity
        onPress={onPress} activeOpacity={0.85} hitSlop={HIT_SLOP} accessibilityRole="button"
        accessibilityLabel={`Knock on ${name || 'their'} door`}
      >
        <LinearGradient
          colors={['#ff8a73', '#ff634a', '#ff4f7b']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
          style={[sw.linkUpBtn, wide && { justifyContent: 'center' }]}
        >
          {heart ? <Heart size={rs(16)} color="#fff" fill="#fff" strokeWidth={2} /> : <Link2 size={rs(16)} color="#fff" strokeWidth={2} />}
          <KnockLabel name={name} style={sw.linkUpBtnText} />
        </LinearGradient>
      </TouchableOpacity>
    </Animated.View>
  );
});

// ─── Shared: hookup facts (age, area, who, hosting) next to the countdown.
const HOSTING_TAG = { can_host: 'can host', can_travel: 'can travel', either: 'host or travel' };
const hookupTags = (h) => {
  if (!h) return [];
  const wanted = !h.age_min && !h.age_max ? '' : h.age_min && h.age_min === h.age_max ? `${h.age_min}` : `${h.age_min || 18}–${h.age_max || 99}`;
  const who = h.looking_for === 'woman' ? 'into women' : h.looking_for === 'man' ? 'into men' : wanted ? 'looking for' : null;
  const range = wanted ? ` ${wanted}` : '';
  return [
    h.area ? `Location: ${h.area}` : null,
    h.age ? `Age: ${h.age}` : null,
    h.gender && h.gender !== 'other' ? `Gender: ${h.gender}` : null,
    who ? who + range : null,
    HOSTING_TAG[h.guided?.hosting] || null,
  ].filter(Boolean);
};
// Hookup posts stay up 7 days, then delete themselves.
const useLiveUntil = (post) => [post.live_until, null];

const LiveChips = ({ post }) => {
  const [liveUntil] = useLiveUntil(post);
  if (post.kind !== 'hookup' || !liveUntil) return null;
  const left = timeLeft(liveUntil);
  return (
    <View style={sw.liveRow}>
      <Text style={[sw.liveChip, left && sw.liveChipHot]}>{left || 'Ended'}</Text>
      {hookupTags(post.hookup).map((tag) => <Text key={tag} style={sw.liveChip}>{tag}</Text>)}
      {!!post.linkup_count && <Text style={sw.liveChip}>{post.linkup_count} linked up</Text>}
    </View>
  );
};

// ─── Shared: right action rail. Each action has its own colour and scales with screen height.
// Paid drop, after its clear preview: the cover blurred, with the price to unlock it.
const PaywallLock = ({ poster, price, busy, onUnlock }) => (
  <View style={StyleSheet.absoluteFill}>
    {poster ? <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} resizeMode="cover" blurRadius={28} /> : null}
    <View style={[StyleSheet.absoluteFill, ss.lockTint]} />
    <View style={ss.lockCenter}>
      <View style={ss.lockIcon}><Lock size={30} color="#fff" /></View>
      <Text style={ss.lockTitle}>The rest is locked</Text>
      <Text style={ss.lockSub}>Unlock once, watch it whenever you want.</Text>
      <TouchableOpacity style={ss.lockBtn} onPress={onUnlock} disabled={busy} activeOpacity={0.85}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={ss.lockBtnText}>Unlock for {price} coins</Text>}
      </TouchableOpacity>
    </View>
  </View>
);

// Admin video drops marked for guests: GUEST_PREVIEW_SECONDS, then sign up to keep watching.
const GUEST_PREVIEW_SECONDS = 9;
// Guests get the Heads up card (to sign-up) after every GUEST_SIGNUP_EVERY drops.
const GUEST_SIGNUP_EVERY = 9;
const openSignUp = (navigation) => navigation.navigate('AuthNav', { screen: 'SignUp', params: { fromFeed: true } });

const GuestLock = ({ poster, onJoin }) => (
  <View style={StyleSheet.absoluteFill}>
    {poster ? <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} resizeMode="cover" blurRadius={28} /> : null}
    <View style={[StyleSheet.absoluteFill, ss.lockTint]} />
    <View style={ss.lockCenter}>
      <Text style={ss.lockTitle}>Sign up to keep watching</Text>
      <Text style={ss.lockSub}>Free. No name, no trace.</Text>
      <TouchableOpacity style={ss.lockBtn} onPress={onJoin} activeOpacity={0.85}>
        <Text style={ss.lockBtnText}>Join Anonixx</Text>
      </TouchableOpacity>
    </View>
  </View>
);

const PlayBadge = () => {
  const { height: winH } = useWindowDimensions();
  const size = Math.max(84, Math.min(108, winH * 0.12));
  const ring = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(ring, { toValue: 1, duration: 1800, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [ring]);
  return (
    <View style={[ss.pauseBadge, { width: size, height: size, borderRadius: size / 2, marginTop: -size / 2 }]} pointerEvents="none">
      <Animated.View
        style={{
          position: 'absolute', width: size, height: size, borderRadius: size / 2, borderWidth: 2,
          borderColor: 'rgba(255,138,115,0.7)',
          opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [0.8, 0] }),
          transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 1.5] }) }],
        }}
      />
      <LinearGradient
        colors={['#ff8a73', '#ff634a', '#e0452e']}
        start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
        style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', paddingLeft: 4, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.35)' }}
      >
        <Play size={Math.round(size * 0.44)} color="#fff" fill="#fff" />
      </LinearGradient>
    </View>
  );
};

// Super admin only: a pencil on Anonixx drops that opens it for editing.
// Uses the flag on the signed-in user when it's there; otherwise asks /admin/me once per admin.
// A failed ask (slow network, server waking up) isn't remembered, so the next slide asks again.
let superCheck = { id: null, p: null };
const useIsSuperAdmin = () => {
  const user = useSelector((st) => st.auth.user);
  const [ok, setOk] = useState(user?.is_super_admin === true);
  useEffect(() => {
    if (!user?.is_admin) { setOk(false); return undefined; }
    if (typeof user.is_super_admin === 'boolean') { setOk(user.is_super_admin); return undefined; }
    if (superCheck.id !== user.id) {
      const id = user.id;
      superCheck = {
        id,
        p: apiFetch('/admin/me').then((r) => {
          if (!r.ok && superCheck.id === id) superCheck = { id: null, p: null };
          return Boolean(r.ok && r.data?.is_super_admin);
        }).catch(() => { if (superCheck.id === id) superCheck = { id: null, p: null }; return false; }),
      };
    }
    let live = true;
    superCheck.p.then((v) => { if (live) setOk(v); });
    return () => { live = false; };
  }, [user?.id, user?.is_admin, user?.is_super_admin]);
  return ok;
};

// Super admin only: people online now, at the top of the rail; opens the Live screen.
const LiveRailBtn = ({ navigation }) => {
  const isSuper = useIsSuperAdmin();
  const n = useLiveCount(isSuper);
  if (!isSuper) return null;
  return <ActionBtn tint={n ? 'live' : 'liveOff'} icon={<Activity size={28} color="#fff" />} count={n} onPress={() => navigation.navigate('AdminLive')} />;
};

// Temporary: one tap opens WhatsApp with this drop's tagged link.
const shareOnWhatsApp = async (p) => {
  const url = encodeURIComponent(dropShareUrl(p.id, 'whatsapp', await myInviteCode()));
  try {
    await Linking.openURL(`whatsapp://send?text=${url}`);
  } catch {
    Linking.openURL(`https://wa.me/?text=${url}`).catch(() => {});
  }
  signal(p.id, 'share');
};

// "Send this to someone" after a rewatch: at most once every few minutes, a few times a visit (as on the web).
const NUDGE_GAP_MS = 3 * 60_000;
const NUDGE_MAX = 3;
const NUDGE_SHOW_MS = 6000;
const nudges = { at: 0, n: 0 };
const takeNudge = () => {
  const now = Date.now();
  if (!QUICK_WHATSAPP || nudges.n >= NUDGE_MAX || now - nudges.at < NUDGE_GAP_MS) return false;
  nudges.at = now;
  nudges.n += 1;
  return true;
};

const WhatsAppRailBtn = ({ post, nudge = false }) => (QUICK_WHATSAPP ? (
  <View>
    <ActionBtn tint="whatsapp" icon={<WhatsAppIcon />} count={null} onPress={() => shareOnWhatsApp(post)} />
    {nudge ? (
      <View style={ss.shareTip} pointerEvents="none">
        <Text style={ss.shareTipText} numberOfLines={1}>Send this to someone</Text>
      </View>
    ) : null}
  </View>
) : null);

const EditRailBtn = ({ post, navigation }) => {
  const isSuper = useIsSuperAdmin();
  if (!isSuper || !post?.is_admin_drop) return null;
  return <ActionBtn tint="edit" icon={<Pencil size={28} color="#fff" />} count={null} onPress={() => navigation.navigate('AdminPosts', { editId: post.id })} />;
};

// View count in the rail (not tappable).
const ViewsStat = React.memo(({ count }) => {
  if (!count) return null;
  const label = count >= 1000 ? `${(count / 1000).toFixed(1)}k` : String(count);
  return (
    <View style={ss.actionBtn}>
      <Eye size={24} color="#fff" />
      <Text style={ss.actionCount}>{label}</Text>
    </View>
  );
});

// Tapping avatar or name opens the profile sheet. Never for official drops (admins go to
// the dashboard instead).
const AuthorProfileTrigger = ({ post, navigation, children }) => {
  const [visible, setVisible] = useState(false);
  const isAdminViewer = useSelector((state) => !!state.auth.user?.is_admin);
  const opensDashboard = post.is_admin_drop && isAdminViewer;
  return (
    <>
      <TouchableOpacity
        onPress={async () => {
          if (opensDashboard) { navigation.navigate('AdminDashboard'); return; }
          const chat = await linkedChat(post.user_id);
          if (chat) navigation.navigate('DropChat', { connectionId: chat });
          else setVisible(true);
        }}
        activeOpacity={post.is_admin_drop && !opensDashboard ? 1 : 0.75}
        disabled={post.is_admin_drop && !opensDashboard}
      >
        {children}
      </TouchableOpacity>
      <AnonProfileSheet
        visible={visible}
        anonymousName={post.anonymous_name}
        userId={post.user_id}
        post={post}
        onClose={() => setVisible(false)}
        navigation={navigation}
      />
    </>
  );
};

// Author avatar at the top of the rail (the name below opens the same profile).
const RailAvatar = ({ post, navigation }) => {
  // A little smaller than the Like / Comment / Save / Share chips (RailIcon): a full photo
  // reads bigger than an icon in the same circle.
  const { height: winH } = useWindowDimensions();
  const chip = Math.round(Math.max(40, Math.min(52, winH * 0.063)) * 0.8);
  return (
  <AuthorProfileTrigger post={post} navigation={navigation}>
    <View style={[sw.railAvatarRing, { width: chip, height: chip, borderRadius: chip / 2 }]}>
      <AuthorAvatar uri={post.avatar_url} seed={post.user_id} name={post.anonymous_name} gender={post.author_gender} />
    </View>
  </AuthorProfileTrigger>
  );
};

// ─── VIDEO SLIDE (ported from MediaFeedScreen.jsx) ───────────────
// Covers for videos posted without one (older R2 uploads), made once per URL.
const posterCache = new Map();
const VideoSlide = ({
  post, isActive, isNear = false, onLike, liked, likesCount, savesCount, onSave, saved, onComment,
  commentCount, isOwnPost, onLinkUp, onMore, onShare, navigation, chromeHidden = false, onUnlock, headerHeight = 0,
  speed = 1, onSpeed, onDuration, guestGate = false,
}) => {
  const likedRef = useRef(liked);
  likedRef.current = liked;
  const likeScale = useRef(new Animated.Value(1)).current;
  const [expanded, setExpanded] = useState(false);
  // Paid drop: video_url is a short clear preview; the full video comes from onUnlock.
  const pw = post.paywall;
  const [fullUrl, setFullUrl] = useState(null);
  const locked = !!pw && !fullUrl;
  const [previewDone, setPreviewDone] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [videoCurrentTime, setVideoCurrentTime] = useState(0);
  const [videoDuration, setVideoDuration] = useState(0);
  const [playerStatus, setPlayerStatus] = useState('loading');
  const wasEverActive = useRef(false);
  const sourceLoaded = useRef(false);
  const plays = useRef({ last: 0, done: 0 });
  const [nudge, setNudge] = useState(false);
  useEffect(() => {
    if (!nudge) return undefined;
    const t = setTimeout(() => setNudge(false), NUDGE_SHOW_MS);
    return () => clearTimeout(t);
  }, [nudge]);

  // Only the current and neighbouring slides load a source, so the next video is ready and
  // only ~3 decoders run at once.
  const player = useVideoPlayer(null, (p) => { p.loop = true; p.muted = false; });
  const activeRef = useRef(isActive);
  activeRef.current = isActive;
  const userPaused = useRef(false);
  // Until the player has drawn its first frame, the cover sits on top of it.
  const [frameReady, setFrameReady] = useState(false);
  // Fill vs. whole-over-blur (utils/mediaFit) — decided once the track's size and the slide's are known.
  const [videoSize, setVideoSize] = useState(null);
  const fillVideo = !!videoSize && videoFills(videoSize.width, videoSize.height);
  const [poster, setPoster] = useState(() => post.cover_url || post.card_image_url || posterCache.get(post.video_url) || null);
  const [slowLoad, setSlowLoad] = useState(false);
  // Smart trim: the full original is streamed, but only [start, end] plays (and loops).
  const clipStart = post.video_edit?.start || 0;
  const clipEnd = post.video_edit?.end || 0;
  // Text timed in the studio shows on the clip's own clock (0 = the first frame that plays).
  const timed = !!post.video_edit?.overlays?.some(isTimed);
  // A track picked in the admin Post Studio plays over the clip, following its
  // play/pause; with mute_original it replaces the clip's own audio.
  const track = post.sound?.url ? post.sound : null;
  const trackPlayer = useAudioPlayer(null);
  const trackLoaded = useRef(false);

  const [isPlaying, setIsPlaying] = useState(false);
  useEffect(() => {
    const sub = player.addListener('playingChange', ({ isPlaying: playing }) => setIsPlaying(playing));
    return () => sub.remove();
  }, [player]);

  useEffect(() => {
    const sub = player.addListener('videoTrackChange', ({ videoTrack }) => {
      if (videoTrack?.size?.width) setVideoSize(videoTrack.size);
    });
    return () => sub.remove();
  }, [player]);

  useEffect(() => {
    if (!track) return;
    if (isActive && isPlaying) {
      if (!trackLoaded.current) {
        trackLoaded.current = true;
        trackPlayer.replace({ uri: track.url });
        trackPlayer.loop = true;
        trackPlayer.volume = track.volume ?? 1;
        if (track.start) trackPlayer.seekTo(track.start).catch?.(() => {});
        if (track.mute_original) player.muted = true;
      }
      trackPlayer.play();
    } else {
      trackPlayer.pause();
    }
  }, [track, isActive, isPlaying, trackPlayer, player]);

  // HLS pieces first; if they fail to load, the plain video file plays instead.
  const onHls = useRef(false);
  useEffect(() => {
    const sub = player.addListener('statusChange', ({ status }) => {
      if (status === 'error' && onHls.current) {
        onHls.current = false;
        player.replaceAsync({ uri: post.video_url }).then(() => {
          if (clipStart) player.currentTime = clipStart;
          if (activeRef.current) player.play();
        }).catch(() => {});
        return;
      }
      setPlayerStatus(status);
    });
    return () => sub.remove();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player]);

  useEffect(() => { player.volume = Math.min(1, Math.max(0, post.video_edit?.volume ?? 1)); }, [player, post.video_edit?.volume]);

  useEffect(() => {
    if (!isActive) return;
    // A trimmed clip polls faster so it doesn't run visibly past its end before looping.
    const id = setInterval(() => {
      const ct = player.currentTime;
      const d = player.duration;
      if (clipEnd && typeof ct === 'number' && (ct >= clipEnd || ct < clipStart - 0.25)) {
        player.currentTime = clipStart;
        return;
      }
      if (typeof ct === 'number' && !isNaN(ct)) {
        setVideoCurrentTime(Math.max(0, ct - clipStart));
        // A jump back to the start after the end is one full play; the second one is a rewatch.
        const p = plays.current;
        const to = clipEnd || d;
        if (to > clipStart && p.last >= to - 1 && ct < p.last - 1 && ++p.done === 2 && takeNudge()) setNudge(true);
        p.last = ct;
      }
      if (clipEnd) setVideoDuration(clipEnd - clipStart);
      else if (typeof d === 'number' && !isNaN(d) && d > 0) setVideoDuration(d);
    }, clipEnd || timed ? 100 : 250);
    return () => clearInterval(id);
  }, [isActive, player, clipStart, clipEnd]);

  // Already unlocked: fetch the full video's link (free) before loading anything.
  const waitForFull = !!pw?.unlocked && !fullUrl;
  useEffect(() => {
    if (!waitForFull || !(isActive || isNear)) return;
    let gone = false;
    onUnlock?.({ silent: true }).then((url) => { if (url && !gone) setFullUrl(url); });
    return () => { gone = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waitForFull, isActive, isNear]);

  useEffect(() => {
    if ((isActive || isNear) && !sourceLoaded.current && !waitForFull) {
      sourceLoaded.current = true;
      onHls.current = !fullUrl && !!post.hls_url;
      player.replaceAsync({ uri: fullUrl || post.hls_url || post.video_url }).then(() => {
        if (clipStart) player.currentTime = clipStart;
        if (activeRef.current) player.play();   // a neighbour stays paused on its first frame
      }).catch(() => {});
    }
    if (isActive) {
      wasEverActive.current = true;
      userPaused.current = false;
      if (sourceLoaded.current) player.play();
    } else if (wasEverActive.current) {
      player.pause();
      plays.current = { last: 0, done: 0 };
      setNudge(false);
      setVideoCurrentTime(0);
      setVideoDuration(0);
      setPreviewDone(false);   // coming back replays the preview
      setGateDone(false);
    }
  }, [isActive, isNear, waitForFull]);

  // Guest preview: pause 9s into the clip; signing up (back on this drop) carries on from there.
  const [gateDone, setGateDone] = useState(false);
  const gateAt = clipStart + GUEST_PREVIEW_SECONDS;
  useEffect(() => {
    if (guestGate && !gateDone && isActive && videoCurrentTime >= gateAt - 0.3) {
      player.pause();
      setGateDone(true);
    }
  }, [guestGate, gateDone, isActive, videoCurrentTime, gateAt, player]);
  useEffect(() => {
    if (!guestGate && gateDone) {
      setGateDone(false);
      if (activeRef.current) player.play();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guestGate]);

  // The preview stops at its end and the lock shows (it would otherwise loop).
  useEffect(() => {
    if (locked && !previewDone && isActive && videoCurrentTime >= (pw.preview_seconds || 3) - 0.3) {
      player.pause();
      setPreviewDone(true);
    }
  }, [locked, previewDone, isActive, videoCurrentTime, pw, player]);

  useReconnected(() => {
    if (!activeRef.current || !sourceLoaded.current || userPaused.current || locked) return;
    if (player.status !== 'error') return player.play();
    const at = player.currentTime || clipStart;
    player.replaceAsync({ uri: fullUrl || (onHls.current ? post.hls_url : post.video_url) }).then(() => {
      player.currentTime = at;
      if (activeRef.current) player.play();
    }).catch(() => {});
  });

  const handleUnlock = async () => {
    if (unlocking) return;
    setUnlocking(true);
    const url = await onUnlock?.({ silent: false });
    setUnlocking(false);
    if (!url) return;
    setFullUrl(url);
    setPreviewDone(false);
    sourceLoaded.current = true;
    player.replaceAsync({ uri: url }).then(() => { if (activeRef.current) player.play(); }).catch(() => {});
  };

  // No cover on the post (older R2 videos): make one from the file itself, once.
  useEffect(() => {
    if (poster || !(isActive || isNear) || !post.video_url || post.video_url.includes('.m3u8')) return;
    let gone = false;
    VideoThumbnails.getThumbnailAsync(post.video_url, { time: Math.round(clipStart * 1000), quality: 0.6 })
      .then(({ uri }) => { posterCache.set(post.video_url, uri); if (!gone) setPoster(uri); })
      .catch(() => {});
    return () => { gone = true; };
  }, [isActive, isNear, poster, post.video_url, clipStart]);

  // The spinner only shows when loading is genuinely slow — a quick load never flashes it.
  useEffect(() => {
    if (!isActive || playerStatus !== 'loading') { setSlowLoad(false); return; }
    const t = setTimeout(() => setSlowLoad(true), 700);
    return () => clearTimeout(t);
  }, [isActive, playerStatus]);

  useEffect(() => { if (videoDuration > 0) onDuration?.(post.id, videoDuration); }, [videoDuration, post.id]);

  // Hold an edge for 2x until you let go; hold anywhere else for the menu. Drag the bottom line to scrub.
  const [held, setHeld] = useState(false);
  const slideW = useRef(1);
  useEffect(() => { if (!isActive) setHeld(false); }, [isActive]);
  useEffect(() => { player.playbackRate = held ? 2 : speed; }, [player, held, speed]);
  const openMenu = () => onMore({ speed, onSpeed });
  const onHold = ({ x }) => {
    const w = slideW.current;
    if (x < w * 0.2 || x > w * 0.8) setHeld(true);
    else openMenu();
  };

  const [scrubT, setScrubT] = useState(null);   // seconds into the clip while dragging
  const scrubWidth = useRef(1);
  const scrubResume = useRef(false);
  const scrubbing = useRef(false);
  const durRef = useRef(0);
  durRef.current = videoDuration;
  const playingRef = useRef(false);
  playingRef.current = isPlaying;
  const scrubTo = (x) => {
    const dur = durRef.current;
    if (!dur) return;
    const r = Math.min(Math.max(0, (x / scrubWidth.current) * dur), dur - 0.05);
    player.currentTime = clipStart + r;
    setScrubT(r);
    setVideoCurrentTime(r);
  };
  const scrubGesture = useMemo(() => (
    Gesture.Pan()
      .runOnJS(true)
      .minDistance(0)
      .failOffsetY([-14, 14])     // a vertical swipe that starts on the bar still scrolls the feed
      .onBegin((e) => {
        if (!durRef.current) return;
        scrubbing.current = true;
        scrubResume.current = playingRef.current;
        player.pause();
        scrubTo(e.x);
      })
      .onUpdate((e) => { if (scrubbing.current) scrubTo(e.x); })
      .onFinalize(() => {
        if (!scrubbing.current) return;
        scrubbing.current = false;
        setScrubT(null);
        if (scrubResume.current) player.play();
      })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [player, clipStart]);

  const handleLikeWithAnim = () => {
    Animated.sequence([
      Animated.spring(likeScale, { toValue: 1.4, friction: 3, useNativeDriver: true }),
      Animated.spring(likeScale, { toValue: 1, friction: 5, useNativeDriver: true }),
    ]).start();
    onLike();
  };

  // A tap pauses or plays; a double tap likes (never unlikes) and drops a heart where the
  // finger landed. Quick extra taps keep adding hearts.
  const { gesture: tapGesture, hearts, removeHeart, cancelPending } = useDoubleTapLike({
    onSingle: () => {
      if (expanded) return setExpanded(false);
      userPaused.current = playingRef.current;
      if (playingRef.current) player.pause(); else player.play();
    },
    onDoubleLike: () => { if (!likedRef.current) { likedRef.current = true; handleLikeWithAnim(); } },
    onLong: onHold,
    onLongEnd: () => setHeld(false),
  });
  useEffect(() => { if (!isActive) cancelPending(); }, [isActive, cancelPending]);


  return (
    <View style={ss.slide} onLayout={(e) => { slideW.current = e.nativeEvent.layout.width || 1; }}>
      {!fillVideo && <FitBackdrop uri={poster} />}
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        contentFit={fillVideo ? 'cover' : 'contain'}
        nativeControls={false}
        allowsPictureInPicture={false}
        pointerEvents="none"
        onFirstFrameRender={() => {
          setFrameReady(true);
          if (player.videoTrack?.size?.width) setVideoSize(player.videoTrack.size);
        }}
      />
      {!frameReady && poster ? (
        <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} resizeMode={fillVideo ? 'cover' : 'contain'} pointerEvents="none" />
      ) : null}
      {/* Tap layer above VideoView: the native video surface can swallow taps otherwise. */}
      <GestureDetector gesture={tapGesture}>
        <View style={StyleSheet.absoluteFill} collapsable={false} />
      </GestureDetector>

      <VideoOverlays overlays={post.video_edit?.overlays} time={timed ? videoCurrentTime : undefined} />

      {locked && previewDone && (
        <PaywallLock poster={poster} price={pw.price} busy={unlocking} onUnlock={handleUnlock} />
      )}
      {guestGate && gateDone && <GuestLock poster={poster} onJoin={() => openSignUp(navigation)} />}

      {(held || speed !== 1) && (
        <View style={ss.fastPill} pointerEvents="none">
          <Text style={ss.fastText}>{held ? '2x  ▶▶' : `${speed}x`}</Text>
        </View>
      )}
      {scrubT !== null && (
        <Text style={ss.scrubTime} pointerEvents="none">
          <Text style={ss.scrubTimeNow}>{fmtClock(scrubT)}</Text> / {fmtClock(videoDuration)}
        </Text>
      )}

      {/* Scrub bar under the chrome, so the rail and Link up keep their taps. */}
      {videoDuration > 0 && !chromeHidden && !locked && (
        <GestureDetector gesture={scrubGesture}>
          <View style={ss.scrubHit} onLayout={(e) => { scrubWidth.current = e.nativeEvent.layout.width || 1; }}>
            <View style={[ss.progressWrap, scrubT !== null && ss.progressWrapOn]} pointerEvents="none">
              <View style={[ss.progressFill, { width: `${Math.min(100, (videoCurrentTime / videoDuration) * 100)}%` }]}>
                {scrubT !== null && <View style={ss.scrubThumb} />}
              </View>
            </View>
          </View>
        </GestureDetector>
      )}

      {playerStatus === 'loading' && slowLoad && <BufferLine />}

      <MediaMark />

      <HeartBursts hearts={hearts} color={RAIL_TINTS.like.ca} onDone={removeHeart} />

      {/* Two-finger hold or scrubbing hides everything but the header and video. */}
      {!chromeHidden && scrubT === null && (
        <>
          <LinearGradient colors={['rgba(0,0,0,0.55)', 'transparent']} style={ss.gradientTop} pointerEvents="none" />
          <LinearGradient colors={['transparent', 'rgba(0,0,0,0.35)', 'rgba(0,0,0,0.82)']} style={ss.gradientBottom} pointerEvents="none" />

          {isActive && videoDuration > 0 && !isPlaying && !(locked && previewDone) && !(guestGate && gateDone) && (
            <PlayBadge />
          )}

          {pw && (
            <View style={[ss.paidPill, { top: headerHeight + 10 }]} pointerEvents="none">
              {locked ? <Lock size={12} color="#fff" /> : <LockOpen size={12} color="#fff" />}
              <Text style={ss.paidPillText}>{locked ? `${pw.price} coins` : 'Unlocked'}</Text>
            </View>
          )}

          <Animated.View style={[ss.rail, ss.railMarked, { opacity: railOpacity }]}>
            <LiveRailBtn navigation={navigation} />
            <RailAvatar post={post} navigation={navigation} />
            <AnimatedActionBtn
              icon={<Heart size={28} color={liked ? THEME.primary : '#fff'} fill={liked ? THEME.primary : 'none'} />}
              tint="like" count={likesCount} onPress={handleLikeWithAnim} active={liked} scaleRef={likeScale}
            />
            <ActionBtn tint="comment" icon={<MessageSquareMore size={28} color="#fff" />} count={commentCount} onPress={onComment} />
            <ActionBtn
              icon={<Bookmark size={28} color={saved ? THEME.primary : '#fff'} fill={saved ? THEME.primary : 'none'} />}
              tint="save" count={savesCount} onPress={onSave} active={saved}
            />
            <ActionBtn
              tint="share" icon={<Share2 size={28} color="#fff" />} count={null}
              onPress={onShare}
            />
            <WhatsAppRailBtn post={post} nudge={nudge} />
            <EditRailBtn post={post} navigation={navigation} />
            <ViewsStat count={post.views_count} />
          </Animated.View>

          <View style={ss.bottomInfo}>
            <View style={ss.authorRow}>
              {/* The avatar is in the rail; the name here opens the same profile. */}
              <AuthorProfileTrigger post={post} navigation={navigation}>
                <View style={ss.authorMeta}>
                  <Text style={ss.authorName}>{post.anonymous_name || 'Anonymous'}</Text>
                  <Text style={ss.timeAgo}>{post.time_ago}{post.kind === 'hookup' ? ' · Hookup' : post.kind === 'confession' ? ' · Confession' : ''}</Text>
                </View>
              </AuthorProfileTrigger>
            </View>

            {post.content ? (
              <TouchableOpacity onPress={() => setExpanded((v) => !v)} activeOpacity={0.85}>
                <InlineMoreText text={post.content} style={ss.contentText} moreStyle={ss.moreText} hookStyle={ss.captionHook} expanded={expanded} marked={!!post.is_admin_drop} />
              </TouchableOpacity>
            ) : null}

            <LiveChips post={post} isOwnPost={isOwnPost} />
            {post.offer ? <DropOffer offer={post.offer} postId={post.id} /> : null}
            {!isOwnPost && !post.is_admin_drop && post.kind !== 'confession' && <LinkUpButton id={post.id} heart={post.kind === 'hookup'} onPress={onLinkUp} name={post.anonymous_name} />}
          </View>

        </>
      )}
    </View>
  );
};

// ─── AUDIO SLIDE: laid out like a video drop, on a doodle wall that lights up with the voice.
const AudioSlide = ({
  post, isActive, onLike, liked, likesCount, savesCount, onSave, saved, onComment,
  commentCount, isOwnPost, onLinkUp, onMore, onShare, navigation, chromeHidden = false,
}) => {
  const audioPlayer = useAudioPlayer(null);
  const audioStatus = useAudioPlayerStatus(audioPlayer);
  const [expanded, setExpanded] = useState(false);

  const position = audioStatus.currentTime || 0;
  const duration = audioStatus.duration || 0;
  const progress = duration > 0 ? Math.min(1, position / duration) : 0;
  const playing = audioStatus.playing;
  const best = useMemo(() => bestMoment(post.audio_envelope), [post.audio_envelope]);
  const playingRef = useRef(false);
  playingRef.current = playing;

  // Slow network: the same loading line as videos, after 0.7s of waiting for sound.
  const waiting = isActive && !!post.audio_url && (audioStatus.isBuffering || !audioStatus.isLoaded);
  const [slowLoad, setSlowLoad] = useState(false);
  useEffect(() => {
    if (!waiting) { setSlowLoad(false); return undefined; }
    const t = setTimeout(() => setSlowLoad(true), 700);
    return () => clearTimeout(t);
  }, [waiting]);

  // Loops like a video.
  useEffect(() => {
    if (!audioStatus.didJustFinish || !isActive) return;
    try { audioPlayer.seekTo(0); audioPlayer.play(); } catch {}
  }, [audioStatus.didJustFinish, isActive, audioPlayer]);

  const audioLoaded = useRef(false);
  useEffect(() => {
    let cancelled = false;
    if (!isActive) { audioPlayer.pause(); return undefined; }
    (async () => {
      try {
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true, shouldPlayInBackground: true });
        if (cancelled) return;
        if (!audioLoaded.current && post.audio_url) {
          audioPlayer.replace({ uri: post.audio_url });
          audioLoaded.current = true;
        }
        audioPlayer.play();
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [isActive, post.audio_url]); // eslint-disable-line react-hooks/exhaustive-deps

  const userPaused = useRef(false);
  useEffect(() => { if (isActive) userPaused.current = false; }, [isActive]);
  const togglePlay = useCallback(() => {
    userPaused.current = playingRef.current;
    try { playingRef.current ? audioPlayer.pause() : audioPlayer.play(); } catch {}
  }, [audioPlayer]);

  useReconnected(() => {
    if (!isActive || userPaused.current || !post.audio_url) return;
    try {
      if (!audioStatus.isLoaded) {
        const at = position;
        audioPlayer.replace({ uri: post.audio_url });
        if (at) audioPlayer.seekTo(at);
      }
      audioPlayer.play();
    } catch {}
  });

  // A tap pauses or plays; a double tap likes; hold for the menu.
  const likedRef = useRef(liked);
  likedRef.current = liked;
  const { gesture: tapGesture, hearts, removeHeart } = useDoubleTapLike({
    onSingle: () => (expanded ? setExpanded(false) : togglePlay()),
    onDoubleLike: () => { if (!likedRef.current) { likedRef.current = true; onLike(); } },
    onLong: onMore,
  });

  return (
    <View style={[ss.slide, { backgroundColor: THEME.background }]}>

      <AudioWall seed={post.id} explicit={post.sensitivity === 'mature'} envelope={post.audio_envelope} player={audioPlayer} playing={playing} />

      <GestureDetector gesture={tapGesture}>
        <View style={StyleSheet.absoluteFill} collapsable={false} />
      </GestureDetector>

      <View style={as.waveCenter} pointerEvents="box-none">
        <SpikyWave envelope={post.audio_envelope} captions={post.audio_captions} player={audioPlayer} playing={playing} />
      </View>

      {duration > 0 && !chromeHidden && (
        <View style={ss.progressWrap} pointerEvents="none">
          <View style={[ss.progressFill, { width: `${progress * 100}%`, opacity: 0.6 }]} />
          {best !== null ? <View style={[as.best, { left: `${best * 100}%` }]} /> : null}
        </View>
      )}
      {slowLoad && <BufferLine />}

      <HeartBursts hearts={hearts} color={RAIL_TINTS.like.ca} onDone={removeHeart} />

      {!chromeHidden && (
        <>
          <LinearGradient colors={['rgba(0,0,0,0.55)', 'transparent']} style={ss.gradientTop} pointerEvents="none" />
          <LinearGradient colors={['transparent', 'rgba(0,0,0,0.35)', 'rgba(0,0,0,0.82)']} style={ss.gradientBottom} pointerEvents="none" />
          {isActive && duration > 0 && !playing && <PlayBadge />}


          <Animated.View style={[ss.rail, { opacity: railOpacity }]}>
            <LiveRailBtn navigation={navigation} />
            <RailAvatar post={post} navigation={navigation} />
            <ActionBtn
              icon={<Heart size={28} color={liked ? THEME.primary : '#fff'} fill={liked ? THEME.primary : 'none'} />}
              tint="like" count={likesCount} onPress={onLike} active={liked}
            />
            <ActionBtn tint="comment" icon={<MessageSquareMore size={28} color="#fff" />} count={commentCount} onPress={onComment} />
            <ActionBtn
              icon={<Bookmark size={28} color={saved ? THEME.primary : '#fff'} fill={saved ? THEME.primary : 'none'} />}
              tint="save" count={savesCount} onPress={onSave} active={saved}
            />
            <ActionBtn tint="share" icon={<Share2 size={28} color="#fff" />} count={null} onPress={onShare} />
            <WhatsAppRailBtn post={post} />
            <EditRailBtn post={post} navigation={navigation} />
            <ViewsStat count={post.views_count} />
          </Animated.View>

          <View style={ss.bottomInfo}>
            <View style={ss.authorRow}>
              <AuthorProfileTrigger post={post} navigation={navigation}>
                <View style={ss.authorMeta}>
                  <Text style={ss.authorName}>{post.anonymous_name || 'Anonymous'}</Text>
                  <Text style={ss.timeAgo}>{post.time_ago}{post.kind === 'hookup' ? ' · Hookup' : post.kind === 'confession' ? ' · Confession' : ''}</Text>
                </View>
              </AuthorProfileTrigger>
            </View>

            {post.content ? (
              <TouchableOpacity onPress={() => setExpanded((v) => !v)} activeOpacity={0.85}>
                <InlineMoreText text={post.content} style={ss.contentText} moreStyle={ss.moreText} hookStyle={ss.captionHook} expanded={expanded} marked={!!post.is_admin_drop} />
              </TouchableOpacity>
            ) : null}

            <LiveChips post={post} isOwnPost={isOwnPost} />
            {!isOwnPost && !post.is_admin_drop && post.kind !== 'confession' && <LinkUpButton id={post.id} heart={post.kind === 'hookup'} onPress={onLinkUp} name={post.anonymous_name} />}
          </View>
        </>
      )}
    </View>
  );
};

// ─── IMAGE CAROUSEL: swipe sideways through a post's photos; up/down moves between posts.
// Photo slideshows from the studio (`auto` seconds per photo) turn on their own while on screen;
// a swipe takes over.
const ImageSlideCarousel = React.memo(({ images, auto = 0, active = false }) => {
  const [index, setIndex] = useState(0);
  const [handTurned, setHandTurned] = useState(false);
  const scroller = useRef(null);
  const onScrollEnd = useCallback((e) => {
    setIndex(Math.round(e.nativeEvent.contentOffset.x / width));
  }, []);
  useEffect(() => { if (!active) setHandTurned(false); }, [active]);
  useEffect(() => {
    if (!auto || !active || handTurned || images.length < 2) return undefined;
    const t = setTimeout(() => {
      const next = (index + 1) % images.length;
      scroller.current?.scrollTo({ x: next * width, animated: next !== 0 });
      setIndex(next);
    }, auto * 1000);
    return () => clearTimeout(t);
  }, [auto, active, handTurned, index, images.length]);
  return (
    <View style={StyleSheet.absoluteFill}>
      <ScrollView
        ref={scroller}
        onScrollBeginDrag={() => setHandTurned(true)}
        horizontal
        snapToInterval={width}
        snapToAlignment="start"
        disableIntervalMomentum
        decelerationRate="fast"
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onScrollEnd}
        scrollEventThrottle={16}
      >
        {images.map((url, i) => (
          <FitImage key={i} uri={url} style={{ width, height: '100%' }} />
        ))}
      </ScrollView>
      <View style={sw.imageDotsRow} pointerEvents="none">
        {images.map((_, i) => (
          <View key={i} style={[sw.imageDot, i === index && sw.imageDotActive]} />
        ))}
        <Text style={sw.imageDotsCount}>{index + 1}/{images.length}</Text>
      </View>
    </View>
  );
});

// ─── TEXT SLIDE ─────────────────────────────────────────────────
// With an image: full-bleed image and caption. Without: the confession card
// (components/feed/ConfessionCard) with its category, headline, facts and action.
// The poster's chosen font for a text drop; older drops (no font_style) keep the default look.
const fontOf = (id) => {
  const f = id && CARD_FONT_STYLES[id];
  return f ? { fontFamily: f.fontFamily, fontStyle: f.fontStyle, letterSpacing: f.letterSpacing } : null;
};

const TextSlide = ({
  post, onLike, liked, likesCount, savesCount, onSave, saved, onComment, commentCount,
  isOwnPost, onLinkUp, onMore, onShare, navigation, headerHeight = 0, chromeHidden = false, isActive = false,
}) => {
  const [liveUntil] = useLiveUntil(post);
  const cardPost = useMemo(() => ({ ...post, live_until: liveUntil }), [post, liveUntil]);
  // A sound the poster picked plays on a loop while this slide is on screen;
  // the chip under the caption mutes it.
  const track = post.sound?.url ? post.sound : null;
  const trackPlayer = useAudioPlayer(null);
  const trackLoaded = useRef(false);
  const [trackMuted, setTrackMuted] = useState(false);
  useEffect(() => {
    if (!track) return;
    if (isActive && !trackMuted) {
      if (!trackLoaded.current) {
        trackLoaded.current = true;
        trackPlayer.replace({ uri: track.url });
        trackPlayer.loop = true;
        trackPlayer.volume = track.volume ?? 1;
        if (track.start) trackPlayer.seekTo(track.start).catch?.(() => {});
      }
      trackPlayer.play();
    } else {
      trackPlayer.pause();
    }
  }, [track, isActive, trackMuted, trackPlayer]);
  const likeScale = useRef(new Animated.Value(1)).current;
  const likedRef = useRef(liked);
  likedRef.current = liked;
  const [expanded, setExpanded] = useState(false);

  const t = CARD_INTENTS[post.intent] || DROP_THEMES[post.theme] || DROP_THEMES['desire'];
  const imageList = Array.isArray(post.images) && post.images.length
    ? post.images
    : (post.media_url && post.media_type === 'image' ? [post.media_url] : []);
  const hasImage = imageList.length > 0;


  const handleLikeWithAnim = () => {
    Animated.sequence([
      Animated.spring(likeScale, { toValue: 1.4, friction: 3, useNativeDriver: true }),
      Animated.spring(likeScale, { toValue: 1, friction: 5, useNativeDriver: true }),
    ]).start();
    onLike();
  };

  // Double tap likes (never unlikes) with a heart where the finger landed; hold for the menu.
  const { gesture: tapGesture, hearts, removeHeart } = useDoubleTapLike({
    onSingle: expanded ? () => setExpanded(false) : null,
    onDoubleLike: () => { if (!likedRef.current) { likedRef.current = true; handleLikeWithAnim(); } },
    onLong: onMore,
  });

  return (
    <View style={[ss.slide, { backgroundColor: t.bgTo }]}>
      {/* Without an image the confession's colour is the background; with one, the image fills the slide. */}
      {/* Text-only: the poster's colour stays underneath, darkened so every confession card reads the same. */}
      {!hasImage && <LinearGradient colors={[t.bgFrom, t.bgTo]} style={StyleSheet.absoluteFill} />}
      {!hasImage && <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(11,15,24,0.78)' }]} pointerEvents="none" />}

      <GestureDetector gesture={tapGesture}>
        <View style={StyleSheet.absoluteFill} collapsable={false}>
          {hasImage ? (
            imageList.length > 1 ? (
              <ImageSlideCarousel images={imageList} auto={post.images_auto || 0} active={isActive} />
            ) : (
              // Phone-shaped photos fill; anything else is shown whole over
              // its own blur (components/feed/FitImage, utils/mediaFit).
              <FitImage uri={imageList[0]} style={StyleSheet.absoluteFill} />
            )
          ) : null}
        </View>
      </GestureDetector>

      {/* Text-only confession card. Empty space passes taps through to the double-tap layer. */}
      {!hasImage && (
        <ConfessionCard
          post={cardPost}
          isOwnPost={isOwnPost}
          onKnock={onLinkUp}
          topInset={headerHeight + rp(8)}
          bottomInset={rp(track ? 120 : 92)}
          headlineFont={fontOf(post.font_style)}
        />
      )}

      <HeartBursts hearts={hearts} color={RAIL_TINTS.like.ca} onDone={removeHeart} />

      {hasImage && <MediaMark />}

      {!chromeHidden && (
        <>
          <LinearGradient colors={['transparent', 'rgba(0,0,0,0.35)', 'rgba(0,0,0,0.75)']} style={ss.gradientBottom} pointerEvents="none" />

          <Animated.View style={[ss.rail, hasImage && ss.railMarked, { opacity: railOpacity }]}>
            <LiveRailBtn navigation={navigation} />
            <RailAvatar post={post} navigation={navigation} />
            <AnimatedActionBtn
              icon={<Heart size={28} color={liked ? THEME.primary : '#fff'} fill={liked ? THEME.primary : 'none'} />}
              tint="like" count={likesCount} onPress={handleLikeWithAnim} active={liked} scaleRef={likeScale}
            />
            <ActionBtn tint="comment" icon={<MessageSquareMore size={28} color="#fff" />} count={commentCount} onPress={onComment} />
            <ActionBtn
              icon={<Bookmark size={28} color={saved ? THEME.primary : '#fff'} fill={saved ? THEME.primary : 'none'} />}
              tint="save" count={savesCount} onPress={onSave} active={saved}
            />
            <ActionBtn
              tint="share" icon={<Share2 size={28} color="#fff" />} count={null}
              onPress={onShare}
            />
            <WhatsAppRailBtn post={post} />
            <EditRailBtn post={post} navigation={navigation} />
            <ViewsStat count={post.views_count} />
          </Animated.View>

          <View style={ss.bottomInfo}>
            <View style={ss.authorRow}>
              <AuthorProfileTrigger post={post} navigation={navigation}>
                <View style={ss.authorMeta}>
                  <Text style={ss.authorName}>{post.anonymous_name || 'Anonymous'}</Text>
                  <Text style={ss.timeAgo}>{post.time_ago}{post.kind === 'hookup' ? ' · Hookup' : post.kind === 'confession' ? ' · Confession' : ''}</Text>
                </View>
              </AuthorProfileTrigger>
            </View>

            {/* Image posts show the confession as a caption below; text-only posts just get "read more". */}
            {hasImage && post.content ? (
              <TouchableOpacity onPress={() => setExpanded((v) => !v)} activeOpacity={0.85}>
                <InlineMoreText text={post.content} style={ss.contentText} moreStyle={ss.moreText} hookStyle={ss.captionHook} expanded={expanded} marked={!!post.is_admin_drop} />
              </TouchableOpacity>
            ) : null}
            {hasImage && <LiveChips post={post} isOwnPost={isOwnPost} />}
            {track && (
              <TouchableOpacity onPress={() => setTrackMuted((m) => !m)} hitSlop={HIT_SLOP} style={sw.liveRow}
                accessibilityLabel={trackMuted ? `Play sound: ${track.title}` : `Mute sound: ${track.title}`}>
                <View style={[sw.liveChip, { flexDirection: 'row', alignItems: 'center', gap: 4 }]}>{trackMuted ? <VolumeX size={rs(12)} color="#fff" strokeWidth={2} /> : <Music size={rs(12)} color="#fff" strokeWidth={2} />}<Text style={{ color: '#fff', fontSize: rf(11), fontWeight: '700' }} numberOfLines={1}>{track.title}</Text></View>
              </TouchableOpacity>
            )}
            {hasImage && post.offer ? <DropOffer offer={post.offer} postId={post.id} /> : null}
            {hasImage && !isOwnPost && !post.is_admin_drop && post.kind !== 'confession' && <LinkUpButton id={post.id} heart={post.kind === 'hookup'} onPress={onLinkUp} name={post.anonymous_name} wide />}
          </View>
        </>
      )}

    </View>
  );
};

// ─── POLL SLIDE (new) ─────────────────────────────────────────────
const PollSlide = ({
  post, isAuthenticated, onVote, onUndoVote, onLike, liked, likesCount, savesCount, onSave, saved,
  onComment, commentCount, isOwnPost, onLinkUp, onMore, navigation, chromeHidden = false,
}) => {
  const t = CARD_INTENTS[post.intent] || DROP_THEMES[post.theme] || DROP_THEMES['desire'];
  // Double tap on any empty part of the slide likes it; hold for the menu.
  const likedRef = useRef(liked);
  likedRef.current = liked;
  const { gesture: tapGesture, hearts, removeHeart } = useDoubleTapLike({
    onSingle: null,
    onDoubleLike: () => { if (!likedRef.current) { likedRef.current = true; onLike(); } },
    onLong: onMore,
  });

  return (
    <View style={[ss.slide, { backgroundColor: t.bgTo }]}>
      <LinearGradient colors={[t.bgFrom, t.bgTo]} style={StyleSheet.absoluteFill} />

      <GestureDetector gesture={tapGesture}>
        <View style={StyleSheet.absoluteFill} collapsable={false} />
      </GestureDetector>

      <View style={sw.pollSlideCenter} pointerEvents="box-none">
        <PollCard poll={post.poll} postId={post.id} isAuthenticated={isAuthenticated} onVote={onVote} onUndo={onUndoVote} />
      </View>

      {!chromeHidden && (
        <>
          <LinearGradient colors={['transparent', 'rgba(0,0,0,0.35)', 'rgba(0,0,0,0.75)']} style={ss.gradientBottom} pointerEvents="none" />

          <Animated.View style={[ss.rail, { opacity: railOpacity }]}>
            <LiveRailBtn navigation={navigation} />
            <RailAvatar post={post} navigation={navigation} />
            <ActionBtn
              icon={<Heart size={28} color={liked ? THEME.primary : '#fff'} fill={liked ? THEME.primary : 'none'} />}
              tint="like" count={likesCount} onPress={onLike} active={liked}
            />
            <ActionBtn tint="comment" icon={<MessageSquareMore size={28} color="#fff" />} count={commentCount} onPress={onComment} />
            <ActionBtn
              icon={<Bookmark size={28} color={saved ? THEME.primary : '#fff'} fill={saved ? THEME.primary : 'none'} />}
              tint="save" count={savesCount} onPress={onSave} active={saved}
            />
            <WhatsAppRailBtn post={post} />
            <EditRailBtn post={post} navigation={navigation} />
            <ViewsStat count={post.views_count} />
          </Animated.View>

          <View style={ss.bottomInfo}>
            <View style={ss.authorRow}>
              <AuthorProfileTrigger post={post} navigation={navigation}>
                <View style={ss.authorMeta}>
                  <Text style={ss.authorName}>{post.anonymous_name || 'Anonymous'}</Text>
                  <Text style={ss.timeAgo}>{post.time_ago}{post.kind === 'hookup' ? ' · Hookup' : post.kind === 'confession' ? ' · Confession' : ''}</Text>
                </View>
              </AuthorProfileTrigger>
            </View>
            <LiveChips post={post} isOwnPost={isOwnPost} />
            {!isOwnPost && !post.is_admin_drop && post.kind !== 'confession' && <LinkUpButton id={post.id} heart={post.kind === 'hookup'} onPress={onLinkUp} name={post.anonymous_name} />}
          </View>
        </>
      )}
      <HeartBursts hearts={hearts} color={RAIL_TINTS.like.ca} onDone={removeHeart} />
    </View>
  );
};

// ─── Promoted live slide
const LiveSlide = ({ live, onPress }) => (
  <View style={[ss.slide, sw.promoSlide]}>
    <View style={sw.promoCenter}>
      <LivePromoCard live={live} onPress={onPress} />
    </View>
  </View>
);

// ─── MAIN SCREEN ──────────────────────────────────────────────────
export default function DropsSwipeScreen({ navigation, route }) {
  const { isAuthenticated, user } = useAuth();
  const { showToast } = useToast();
  const insets = useSafeAreaInsets();
  useEffect(() => { if (isAuthenticated) loadKnocked(); }, [isAuthenticated]);
  const tabBarHeight = useBottomTabBarHeight();
  // Estimated slide height; onLayout replaces it with the measured one.
  const estimatedSlideHeight = height - tabBarHeight;
  const [listHeight, setListHeight] = useState(estimatedSlideHeight);
  // Height of the header (inset + padding + icon row), so text isn't hidden under it.
  const headerHeight = insets.top + rp(8) + rs(34) + rp(12);
  const dispatch = useDispatch();

  // ── Two-finger hold hides all overlays except the header; lifting a finger brings them back.
  // Uses gesture-handler (PanResponder can't see a second finger join), with an exact
  // numberOfPointers().
  const [chromeHidden, setChromeHidden] = useState(false);
  const chromeLongPress = useMemo(() => (
    Gesture.LongPress()
      .numberOfPointers(2)
      .minDuration(450)
      .maxDistance(30)
      .onStart(() => { runOnJS(setChromeHidden)(true); })
      .onFinalize(() => { runOnJS(setChromeHidden)(false); })
  ), []);

  const [posts, setPosts] = useState([]);
  const [linkedPost, setLinkedPost] = useState(null);
  const [linkLock, setLinkLock] = useState(null);         // 'guest': an 18+ link waiting on sign-in
  const [linkedQueue, setLinkedQueue] = useState(null);   // search results, played before the feed
  const [feedAds, setFeedAds] = useState([]);
  // Only the drop on screen counts, so an offer never lands behind the viewer.
  const [moments, setMoments] = useState(() => new Set());
  const onScreenRef = useRef(null);
  const interested = useCallback((id) => {
    if (id !== onScreenRef.current) return;
    setMoments((cur) => (cur.has(id) ? cur : new Set(cur).add(id)));
  }, []);
  const [promotedLives, setPromotedLives] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [sessionLimitReached, setSessionLimitReached] = useState(false);
  const [replay, setReplay] = useState([]);   // shuffled re-runs once the feed is exhausted (handleEndReached)
  const [activeIndex, setActiveIndex] = useState(0);
  const [screenFocused, setScreenFocused] = useState(true);
  const [menuVisible, setMenuVisible] = useState(false);

  const [likeMap, setLikeMap] = useState({});
  // Latest like / save state for the handlers, so a tap never acts on a stale copy.
  const likeMapRef = useRef(likeMap);
  likeMapRef.current = likeMap;
  const touchedRef = useRef({});   // when the viewer last liked, saved or commented on each drop
  const [saveMap, setSaveMap] = useState({});
  const saveMapRef = useRef(saveMap);
  saveMapRef.current = saveMap;
  const [saveCounts, setSaveCounts] = useState({});
  const [commentCounts, setCommentCounts] = useState({});
  const [reportPost, setReportPost] = useState(null);
  const [postMenu, setPostMenu] = useState(null);   // { post, speed?, onSpeed? } from a long-press
  const [playSpeed, setPlaySpeed] = useState(1);   // video speed for this session
  const [clearMode, setClearMode] = useState(false);   // Clear display: only the video
  const [commentSheet, setCommentSheet] = useState({ visible: false, postId: null, isOwner: false });

  const loadingRef = useRef(false);
  const cursorRef = useRef(null);
  // The shared drop the visit opened on: the first page after it leans towards drops like it.
  const likeRef = useRef(route?.params?.dropId || null);
  const sessionPostsRef = useRef(0);
  const hasMoreRef = useRef(true);
  const hasLoadedRef = useRef(false);
  const viewedRef = useRef(new Set());
  const flatListRef = useRef(null);

  // Promoted lives — fetched once, mixed into the drop stream below (see `data`).
  useEffect(() => {
    livesApi.promoted().then((r) => setPromotedLives(r.lives || [])).catch(() => {});
  }, [dispatch]);

  // Ads: this platform, 18+ ones only for people who confirmed their age.
  const adultOk = !!user?.age_verified;
  useEffect(() => {
    adHeaders()
      .then((headers) => fetch(`${API_BASE_URL}/api/v1/ads/active?limit=20&platform=app&adult_ok=${adultOk}`, { headers }))
      .then((res) => (res.ok ? res.json() : null))
      .then((d) => { if (d) setFeedAds(d.ads || []); })
      .catch(() => { /* offline: the feed skips ads this session */ });
  }, [adultOk, isAuthenticated]);
  const hideAd = useCallback((id) => setFeedAds((cur) => cur.filter((a) => a.id !== id)), []);
  const patchAd = useCallback((id, p) => setFeedAds((cur) => cur.map((a) => (a.id === id ? { ...a, ...p } : a))), []);
  // An ad's comments are a thread on its hidden drop (thread_id); the sheet is the drops' one.
  const openAdComments = useCallback((ad) => {
    if (ad.thread_id) setCommentSheet({ visible: true, postId: ad.thread_id, isOwner: false, adId: ad.id });
  }, []);

  const loadFeed = useCallback(async (reset = false) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 20000);
    try {
      const token = await AsyncStorage.getItem('token');
      const headers = { ...placeHeaders() };   // local-first feed and the viewer's hour (utils/country.js)
      if (token) headers['Authorization'] = `Bearer ${token}`;
      // Guests: the device id lets the feed skip drops this phone has already seen.
      const deviceId = await getDeviceId().catch(() => null);
      if (deviceId) headers['X-Device-Id'] = deviceId;
      const currentOffset = reset ? 0 : sessionPostsRef.current;
      const params = `session_posts=${currentOffset}` +
        (!reset && cursorRef.current ? `&cursor=${encodeURIComponent(cursorRef.current)}` : '') +
        (reset && likeRef.current ? `&like=${encodeURIComponent(likeRef.current)}` : '');

      const res = await fetch(`${API_BASE_URL}/api/v1/drops/feed?${params}`, { headers, signal: ctl.signal });
      if (!res.ok) {
        if (res.status === 401) await AsyncStorage.removeItem('token');
        setLoadError(true);
        return;
      }
      const data = await res.json();
      setLoadError(false);

      if (data.message === 'session_limit') {
        setSessionLimitReached(true);
        return;
      }

      const fresh = data.posts || [];
      if (reset) setReplay([]);
      setPosts((prev) => {
        const merged = reset ? fresh : [...prev, ...fresh];
        const seen = new Set();
        return merged.filter((p) => {
          if (!p.id || seen.has(p.id)) return false;
          seen.add(p.id);
          return true;
        });
      });
      setLikeMap((prev) => {
        const next = { ...prev };
        fresh.forEach((p) => { next[p.id] = { liked: p.is_liked || false, count: p.likes_count || 0 }; });
        return next;
      });
      setSaveMap((prev) => {
        const next = { ...prev };
        fresh.forEach((p) => { next[p.id] = p.is_saved || false; });
        return next;
      });
      setSaveCounts((prev) => {
        const next = { ...prev };
        fresh.forEach((p) => { next[p.id] = p.saves_count || 0; });
        return next;
      });
      setCommentCounts((prev) => {
        const next = { ...prev };
        fresh.forEach((p) => { next[p.id] = p.thread_count || 0; });
        return next;
      });
      sessionPostsRef.current = data.session_posts;
      cursorRef.current = data.next_cursor || null;
      hasMoreRef.current = !!data.has_more;
    } catch {
      setLoadError(true);
    } finally {
      clearTimeout(timer);
      setLoading(false);
      loadingRef.current = false;
    }
  }, [showToast]);

  useFocusEffect(
    useCallback(() => {
      setScreenFocused(true);
      if (!hasLoadedRef.current) {
        hasLoadedRef.current = true;
        loadFeed(true);
      } else if (route?.params?.refresh) {
        loadFeed(true);
        flatListRef.current?.scrollToOffset({ offset: 0, animated: true });
      }
      return () => setScreenFocused(false);
    }, [route?.params?.refresh])
  );

  // How long each drop stays on screen teaches the feed: a quick skip, a long look, a full watch.
  const dwellRef = useRef(null);            // { id, at } for the drop on screen
  const durationsRef = useRef(new Map());   // video length by drop id
  const noteDuration = useCallback((id, d) => { durationsRef.current.set(id, d); }, []);
  const flushDwell = useCallback((nextId = null) => {
    const cur = dwellRef.current;
    if (cur && cur.id !== nextId) {
      signal(cur.id, 'watch', { ms: Date.now() - cur.at, duration: durationsRef.current.get(cur.id) || null });
    }
    if (!cur || cur.id !== nextId) dwellRef.current = nextId ? { id: nextId, at: Date.now() } : null;
  }, []);
  useEffect(() => { if (!screenFocused) flushDwell(null); }, [screenFocused, flushDwell]);

  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 60 }).current;
  const focusedRef = useRef(true);
  const activeIndexRef = useRef(0);
  activeIndexRef.current = activeIndex;
  focusedRef.current = screenFocused;
  // Back on the feed: line the list up with the drop you left on.
  useEffect(() => {
    if (!screenFocused) return;
    const id = requestAnimationFrame(() => flatListRef.current?.scrollToOffset({ offset: activeIndexRef.current * listHeight, animated: false }));
    return () => cancelAnimationFrame(id);
  }, [screenFocused, listHeight]);
  // Guests answer the 18+ question before an adults-only drop is shown, played or counted.
  const adultAnswer = useAdultAnswer();
  const adultLocked = !isAuthenticated && adultAnswer !== 'yes';
  const adultLockedRef = useRef(adultLocked);
  adultLockedRef.current = adultLocked;

  const onViewableItemsChanged = useRef(({ viewableItems }) => {
    // Hidden behind another screen, a resize can shift the list; keep the drop you were on.
    if (!focusedRef.current) return;
    if (viewableItems.length > 0) {
      const item = viewableItems[0];
      setActiveIndex(item.index);
      markSeen(item.item);
    }
  }).current;
  // Only real drops are view-tracked.
  const markSeen = (it) => {
    const held = adultLockedRef.current && isAdultDrop(it);
    const postId = it && !it.__ad && !it.__live && !held ? it.id : null;
    flushDwell(postId);
    if (postId && !viewedRef.current.has(postId)) {
      viewedRef.current.add(postId);
      trackView(postId);
    }
  };

  const trackView = useCallback(async (postId) => {
    try {
      const token = await AsyncStorage.getItem('token');
      const deviceId = await getDeviceId();
      const res = await fetch(`${API_BASE_URL}/api/v1/drops/${postId}/view`, {
        method: 'POST',
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(deviceId ? { 'X-Device-Id': deviceId } : {}),
        },
      });
      const data = await res.json().catch(() => null);
      if (typeof data?.views_count === 'number') {
        setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, views_count: data.views_count } : p)));
      }
    } catch {}
  }, []);

  const handleLike = useCallback(async (postId) => {
    if (!isAuthenticated) {
      showToast({ type: 'warning', message: "Sign in to like" });
      navigation.navigate('AuthNav', { screen: 'Login' });
      return;
    }
    touchedRef.current[postId] = Date.now();
    const current = likeMapRef.current[postId] || { liked: false, count: 0 };
    const newLiked = !current.liked;
    const nextState = { liked: newLiked, count: Math.max(0, current.count + (newLiked ? 1 : -1)) };
    likeMapRef.current = { ...likeMapRef.current, [postId]: nextState };
    setLikeMap((prev) => ({ ...prev, [postId]: nextState }));
    try {
      const token = await AsyncStorage.getItem('token');
      await fetch(`${API_BASE_URL}/api/v1/drops/${postId}/like`, {
        method: newLiked ? 'POST' : 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      setLikeMap((prev) => ({ ...prev, [postId]: current }));
    }
  }, [isAuthenticated, navigation, showToast]);

  // Paid drop: pays (after a confirm) and returns the full video's link, or null.
  // silent = already unlocked, just fetching a fresh link.
  const handleUnlock = useCallback(async (post, { silent } = {}) => {
    const price = post.paywall?.price;
    if (!isAuthenticated) {
      showToast({ type: 'info', message: 'Sign up to unlock' });
      navigation.navigate('AuthNav', { screen: 'Login' });
      return null;
    }
    if (!silent) {
      const ok = await new Promise((resolve) => Alert.alert(
        'Unlock this drop?',
        `${price} coins. Yours to rewatch any time.`,
        [
          { text: 'Not now', style: 'cancel', onPress: () => resolve(false) },
          { text: `Unlock · ${price} coins`, onPress: () => resolve(true) },
        ],
        { cancelable: true, onDismiss: () => resolve(false) },
      ));
      if (!ok) return null;
    }
    try {
      const token = await AsyncStorage.getItem('token');
      const res = await fetch(`${API_BASE_URL}/api/v1/drops/${post.id}/unlock`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 402) {
        showToast({ type: 'warning', message: `You need ${price} coins to unlock this one.` });
        navigation.navigate('Coins');
        return null;
      }
      if (!res.ok || !data.video_url) {
        showToast({ type: 'error', message: (typeof data.detail === 'string' && data.detail) || "Couldn't unlock it. Try again." });
        return null;
      }
      if (data.charged) {
        dispatch(fetchBalance());
        setPosts((prev) => prev.map((p) => (p.id === post.id ? { ...p, paywall: { ...p.paywall, unlocked: true } } : p)));
      }
      return data.video_url;
    } catch {
      showToast({ type: 'error', message: "Couldn't reach Anonixx. Try again." });
      return null;
    }
  }, [isAuthenticated, navigation, showToast, dispatch]);

  const handleSave = useCallback(async (postId) => {
    if (!isAuthenticated) {
      showToast({ type: 'warning', message: 'Sign in to save' });
      navigation.navigate('AuthNav', { screen: 'Login' });
      return;
    }
    touchedRef.current[postId] = Date.now();
    const wasSaved = saveMapRef.current[postId];
    saveMapRef.current = { ...saveMapRef.current, [postId]: !wasSaved };
    setSaveMap((prev) => ({ ...prev, [postId]: !wasSaved }));
    setSaveCounts((prev) => ({ ...prev, [postId]: Math.max(0, (prev[postId] || 0) + (wasSaved ? -1 : 1)) }));
    try {
      const token = await AsyncStorage.getItem('token');
      await fetch(`${API_BASE_URL}/api/v1/drops/${postId}/save`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      setSaveMap((prev) => ({ ...prev, [postId]: wasSaved }));
      setSaveCounts((prev) => ({ ...prev, [postId]: Math.max(0, (prev[postId] || 0) + (wasSaved ? 1 : -1)) }));
    }
  }, [isAuthenticated, navigation, showToast]);

  // Sharing is for members: guests are sent to sign in, like Like and Save.
  const askToSignIn = useCallback(() => {
    showToast({ type: 'warning', message: 'Sign in to share' });
    navigation.navigate('AuthNav', { screen: 'Login' });
  }, [showToast, navigation]);
  const isSuper = useIsSuperAdmin();
  const [adminShare, setAdminShare] = useState(null);
  const [shown, setShown] = useState({});
  const handleShare = useCallback((post) => {
    if (!isAuthenticated) { askToSignIn(); return; }
    if (isSuper) { setAdminShare(post); return; }
    if (post.media_type === 'voice' && post.audio_url) {
      confirm({ title: 'Share as video?', message: 'Ready for TikTok, Instagram or Status.', confirmLabel: 'Share as video', cancelLabel: 'Just the link', icon: 'info' })
        .then((video) => (video ? shareVoiceVideo(post, showToast) : sharePost(post)));
      return;
    }
    sharePost(post);
  }, [isAuthenticated, isSuper, askToSignIn, showToast]);

  // Not interested: gone from this feed now, and the server keeps it out of later pages.
  const handleNotInterested = useCallback(async (post) => {
    setPosts((prev) => prev.filter((p) => p.id !== post.id));
    showToast({ type: 'success', message: "Got it. Less like this." });
    if (!isAuthenticated) return;
    try {
      const token = await AsyncStorage.getItem('token');
      await fetch(`${API_BASE_URL}/api/v1/drops/${post.id}/not-interested`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {}
  }, [isAuthenticated, showToast]);

  const handleVote = useCallback(async (postId, optionIndex) => {
    if (!isAuthenticated && optionIndex !== null) {
      showToast({ type: 'info', message: 'Sign in to vote' });
      return;
    }
    try {
      const data = await sendPollVote(postId, optionIndex);
      setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, poll: applyPollVote(p.poll, data) } : p)));
    } catch (e) {
      showToast({ type: 'error', message: e.message });
    }
  }, [isAuthenticated, showToast]);

  const handleLinkUp = useCallback((post) => {
    if (!isAuthenticated) {
      showToast({ type: 'warning', message: 'Sign in to knock.' });
      return;
    }
    knockIn(navigation, post, showToast);
  }, [isAuthenticated, navigation, showToast]);

  // A failed "load more" retries quietly every few seconds.
  useEffect(() => {
    if (!loadError || !posts.length || !screenFocused) return;
    const t = setTimeout(() => loadFeed(false), 5000);
    return () => clearTimeout(t);
  }, [loadError, posts.length, screenFocused, loadFeed]);

  // Out of new posts: replay a shuffle of what's loaded (videos first, then any media, then all).
  const handleEndReached = useCallback(() => {
    if (loadingRef.current) return;
    if (hasMoreRef.current && !sessionLimitReached) { loadFeed(false); return; }
    const drops = posts.filter((p) => p.id && p.type !== 'divider');
    if (!drops.length) return;
    setReplay((prev) => {
      const videos = drops.filter((p) => p.video_url);
      const media = drops.filter((p) => p.video_url || p.media_url || p.images?.length);
      const pool = [...(videos.length >= 3 ? videos : media.length >= 3 ? media : drops)];
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      const lastId = prev.length ? prev[prev.length - 1].id : drops[drops.length - 1].id;
      if (pool.length > 1 && pool[0].id === lastId) pool.push(pool.shift());
      return [...prev, ...pool.map((p, i) => ({ ...p, __replayKey: `${p.id}~r${prev.length + i}` }))];
    });
  }, [sessionLimitReached, loadFeed, posts]);

  const getItemLayout = useCallback((_, index) => ({ length: listHeight, offset: listHeight * index, index }), [listHeight]);
  const keyExtractor = useCallback((item) => item.__replayKey || item.id, []);


  // Mix in a promoted live every LIVE_FREQUENCY drops and an ad every FEED_AD_FREQUENCY.
  const data = useMemo(() => {
    const lead = linkedQueue || (linkedPost ? [linkedPost] : null);
    const leadIds = new Set((lead || []).map((p) => p.id));
    const base = lead ? [...lead, ...posts.filter((p) => !leadIds.has(p.id))] : posts;
    let out = base;
    if (feedAds.length > 0 || promotedLives.length > 0) {
      out = [];
      const shown = new Map();
      let lIdx = 0;
      let adDue = false;
      let lastAd = 0;
      base.forEach((p, i) => {
        out.push(p);
        const n = i + 1;
        if (n % LIVE_FREQUENCY === 0 && promotedLives.length > 0 && lIdx < promotedLives.length * 3) {
          const l = promotedLives[lIdx % promotedLives.length];
          lIdx++;
          out.push({ id: `live-${l.id}-${n}`, __live: l });
        }
        if (n - lastAd >= FEED_AD_FREQUENCY) adDue = true;
        const moment = !adDue && moments.has(p.id) && n - lastAd >= MOMENT_GAP;
        // Ads sit between calm drops (never next to mature, hookup or vulnerable ones); adult offers may
        // follow a mature drop about the same thing, never a vulnerable one. Same as the website.
        const pair = [p, base[i + 1]];
        if (!(adDue || moment) || !feedAds.length || !pair.every(notVulnerable)) return;
        const a = pickAd(feedAds, p.ad_context || [], shown, pair.every(calmForAds), moment);
        if (a) {
          shown.set(a.id, (shown.get(a.id) || 0) + 1);
          adDue = false;
          lastAd = n;
          out.push({ id: `ad-${a.id}-${n}`, __ad: a });
        }
      });
    }
    return replay.length ? [...out, ...replay] : out;
  }, [posts, linkedPost, linkedQueue, feedAds, promotedLives, replay, moments]);

  const held = adultLocked && isAdultDrop(data[activeIndex]);
  const asking = held && screenFocused && adultAnswer === null;
  const wasHeld = useRef(false);
  useEffect(() => {
    if (wasHeld.current && !adultLocked) markSeen(data[activeIndex]);
    wasHeld.current = held;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [held, adultLocked]);

  const onScreenId = data[activeIndex] && !data[activeIndex].__ad && !data[activeIndex].__live && !held ? data[activeIndex].id : null;
  onScreenRef.current = screenFocused ? onScreenId : null;
  useEffect(() => {
    if (!onScreenId || !screenFocused) return undefined;
    const t = setTimeout(() => interested(onScreenId), MOMENT_DWELL_MS);
    return () => clearTimeout(t);
  }, [onScreenId, screenFocused, interested]);

  // Guests: the "Heads up" card opens after every 9th drop they've seen; it leads to sign-up
  // or sign-in, or Not now (same as the website).
  const guestSeen = useRef(new Set());
  const [headsUp, setHeadsUp] = useState(false);
  useEffect(() => {
    if (isAuthenticated || !screenFocused) return;
    const item = data[activeIndex];
    if (!item || item.__ad || item.__live) return;
    const key = item.__replayKey || item.id;
    if (guestSeen.current.has(key)) return;
    guestSeen.current.add(key);
    const n = guestSeen.current.size;
    if (n > 1 && (n - 1) % GUEST_SIGNUP_EVERY === 0) setHeadsUp(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, isAuthenticated, screenFocused]);

  // Counts for the drop on screen (and the next two) refresh on arrival and every STATS_EVERY_MS
  // while it stays up, so likes, saves, comments and views never wait for the next feed load.
  const statsIds = data.slice(activeIndex, activeIndex + STATS_AHEAD)
    .filter((p) => p?.id && !p.__ad && !p.__live).map((p) => p.id).join(',');
  useEffect(() => {
    if (!statsIds || !screenFocused) return undefined;
    let live = true;
    const pull = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/v1/drops/stats?ids=${statsIds}`);
        const { stats } = await res.json();
        if (!live || !stats) return;
        const now = Date.now();
        const fresh = Object.entries(stats).filter(([id]) => now - (touchedRef.current[id] || 0) > TOUCH_GRACE_MS);
        if (!fresh.length) return;
        const apply = (prev, pick) => {
          let next = prev;
          fresh.forEach(([id, s]) => {
            const v = pick(prev[id], s);
            if (v !== undefined && JSON.stringify(v) !== JSON.stringify(prev[id])) next = { ...next, [id]: v };
          });
          return next;
        };
        setLikeMap((prev) => apply(prev, (cur, s) => ({ liked: cur?.liked || false, count: s.likes_count })));
        setSaveCounts((prev) => apply(prev, (_, s) => s.saves_count));
        setCommentCounts((prev) => apply(prev, (_, s) => s.thread_count));
        setPosts((prev) => (fresh.some(([id, s]) => prev.find((p) => p.id === id)?.views_count !== s.views_count)
          ? prev.map((p) => (stats[p.id] ? { ...p, views_count: stats[p.id].views_count } : p))
          : prev));
      } catch { /* keep what's shown */ }
    };
    pull();
    const timer = setInterval(pull, STATS_EVERY_MS);
    return () => { live = false; clearInterval(timer); };
  }, [statsIds, screenFocused]);

  // An admin edit of a drop in this feed: swap in the saved version where it sits.
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('drop:updated', async (id) => {
      try {
        const token = await AsyncStorage.getItem('token');
        const res = await fetch(`${API_BASE_URL}/api/v1/drops/single/${id}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
        const { post } = await res.json();
        if (post) setPosts((prev) => prev.map((p) => (p.id === id ? post : p)));
      } catch { /* the next load brings it */ }
    });
    return () => sub.remove();
  }, []);

  // ── Our own pan drives slide changes so a swipe snaps instantly (native paging always glides).
  // A flick or a drag past SNAP_DRAG moves one slide.
  const SNAP_DRAG = 0.15;
  const SNAP_VELOCITY = 500;   // px/s
  // `from` is captured when the drag starts: activeIndex can flip to the next
  // slide mid-drag (viewability), and counting from that would skip one.
  const swipeRef = useRef({ index: 0, height: listHeight, count: 0, from: 0 });
  swipeRef.current.index = activeIndex;
  swipeRef.current.height = listHeight;
  swipeRef.current.count = data.length;
  const goTo = useCallback((offset) => flatListRef.current?.scrollToOffset({ offset, animated: false }), []);
  const feedPan = useMemo(() => (
    Gesture.Pan()
      .runOnJS(true)
      .activeOffsetY([-16, 16])     // a tap that drifts a little stays a tap
      .failOffsetX([-15, 15])       // sideways swipes belong to photo carousels / the scrub bar
      .onStart(() => {
        const r = swipeRef.current;
        r.from = r.index;
        fadeRail(false);
      })
      .onUpdate((e) => {
        const r = swipeRef.current;
        const max = Math.max(0, (r.count - 1) * r.height);
        goTo(Math.min(max, Math.max(0, r.from * r.height - e.translationY)));
      })
      .onEnd((e) => {
        const r = swipeRef.current;
        let next = r.from;
        if (e.translationY < -r.height * SNAP_DRAG || e.velocityY < -SNAP_VELOCITY) next += 1;
        else if (e.translationY > r.height * SNAP_DRAG || e.velocityY > SNAP_VELOCITY) next -= 1;
        next = Math.min(Math.max(0, next), Math.max(0, r.count - 1));
        goTo(next * r.height);
      })
      .onFinalize((_, ok) => {
        // cancelled mid-drag (e.g. a second finger for the declutter hold): settle back
        if (!ok) goTo(swipeRef.current.from * swipeRef.current.height);
        fadeRail(true);
      })
  ), [goTo]);
  const feedGestures = useMemo(() => Gesture.Simultaneous(chromeLongPress, feedPan), [chromeLongPress, feedPan]);

  // Opened from a shared link (anonixx.com/drop/<id>): show that drop first.
  const linkedDropId = route?.params?.dropId;
  const inviteFromLink = route?.params?.r;
  useEffect(() => { if (inviteFromLink) rememberInvite(inviteFromLink); }, [inviteFromLink]);
  const linkedCommentId = route?.params?.commentId;   // from a comment notification: open the comments on it
  const searchQueue = route?.params?.queue;
  // Before the first frame, so the slide that was on screen never starts playing.
  useLayoutEffect(() => {
    if (!Array.isArray(searchQueue) || !searchQueue.length) return;
    const at = Math.max(0, searchQueue.findIndex((p) => p.id === linkedDropId));
    setLinkedQueue([...searchQueue.slice(at), ...searchQueue.slice(0, at)]);
    setActiveIndex(0);
    flatListRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [searchQueue, linkedDropId]);
  useEffect(() => {
    if (!linkedDropId || searchQueue) return;
    (async () => {
      try {
        const token = await AsyncStorage.getItem('token');
        const res = await fetch(`${API_BASE_URL}/api/v1/drops/single/${encodeURIComponent(linkedDropId)}`, {
          headers: token ? { Authorization: `Bearer ${token}`, 'X-Content-Mode': 'full' } : {},
        });
        if (!res.ok) {
          // Hidden drops look gone to the server; a guest may just need to sign in.
          if (!token) setLinkLock('guest');
          else showToast({ type: 'info', message: "That confession is gone." });
          return;
        }
        setLinkLock(null);
        const d = await res.json();
        setLinkedPost(d.post);
        flatListRef.current?.scrollToOffset({ offset: 0, animated: false });
        if (likeRef.current !== d.post.id) {
          likeRef.current = d.post.id;
          loadFeed(true);
        }
        if (linkedCommentId) {
          setCommentSheet({ visible: true, postId: d.post.id, isOwner: !!d.post.is_own_post, focusId: linkedCommentId });
        }
      } catch { /* offline — the normal feed still shows */ }
    })();
  }, [linkedDropId, linkedCommentId, searchQueue, showToast, isAuthenticated, loadFeed]);

  // Prefetch the next page a few slides before the end, and warm the image cache ahead.
  const PREFETCH_AHEAD = 4;
  useEffect(() => {
    if (data.length > 0 && activeIndex >= data.length - PREFETCH_AHEAD) handleEndReached();
    for (let i = activeIndex + 1; i <= activeIndex + 3 && i < data.length; i++) {
      const it = data[i];
      if (!it || it.__ad || it.__live) continue;
      [it.image_url, it.card_image_url, ...(it.images || []).map((im) => (typeof im === 'string' ? im : im?.url))]
        .filter(Boolean)
        .forEach((u) => Image.prefetch(u).catch(() => {}));
    }
  }, [activeIndex, data, handleEndReached]);

  const renderItem = useCallback(({ item, index }) => {
    if (item.__ad) {
      return (
        <View style={{ height: listHeight, width }}>
          <AdDrop ad={item.__ad} isActive={index === activeIndex && screenFocused} onHide={hideAd} onComment={openAdComments} onPatch={patchAd} topInset={headerHeight} />
        </View>
      );
    }
    if (item.__live) {
      return (
        <View style={{ height: listHeight, width }}>
          <LiveSlide live={item.__live} onPress={(l) => navigation.navigate('LiveRoom', { liveId: l.id })} />
        </View>
      );
    }

    if (adultLocked && isAdultDrop(item)) return <View style={{ height: listHeight, width }} />;

    const veiled = !!item.blur && item.kind !== 'hookup' && !shown[item.id];
    const isActive = index === activeIndex && screenFocused && !veiled;
    // the slides either side preload, so a swipe lands on a ready frame
    const isNear = screenFocused && Math.abs(index - activeIndex) === 1;
    const likeState = likeMap[item.id] || { liked: false, count: 0 };
    const commonProps = {
      post: item,
      liked: likeState.liked,
      likesCount: likeState.count,
      saved: saveMap[item.id] || false,
      savesCount: saveCounts[item.id] || 0,
      commentCount: commentCounts[item.id] || 0,
      onLike: () => { if (!likeMapRef.current[item.id]?.liked) interested(item.id); handleLike(item.id); },
      onSave: () => { if (!saveMapRef.current[item.id]) interested(item.id); handleSave(item.id); },
      onComment: () => { interested(item.id); setCommentSheet({ visible: true, postId: item.id, isOwner: item.is_own_post }); },
      isOwnPost: item.is_own_post || false,
      onLinkUp: () => handleLinkUp(item),
      onMore: (extra) => setPostMenu({ post: item, ...(extra || {}) }),
      onShare: () => { interested(item.id); handleShare(item); },
      navigation,
      headerHeight,
      chromeHidden: chromeHidden || clearMode,
    };

    let slide;
    if (item.video_url) {
      slide = (
        <VideoSlide
          {...commonProps} isActive={isActive} isNear={isNear} onUnlock={(o) => handleUnlock(item, o)}
          guestGate={!isAuthenticated && !!item.guest_preview && !item.paywall}
          speed={playSpeed} onSpeed={setPlaySpeed} onDuration={noteDuration}
        />
      );
    } else if (item.audio_url) {
      slide = <AudioSlide {...commonProps} isActive={isActive} />;
    } else if (item.poll) {
      slide = <PollSlide {...commonProps} isAuthenticated={isAuthenticated} onVote={(i) => handleVote(item.id, i)} onUndoVote={() => handleVote(item.id, null)} />;
    } else {
      slide = <TextSlide {...commonProps} isActive={isActive} />;
    }
    return (
      <View style={{ height: listHeight, width }}>
        {slide}
        {veiled ? <SensitiveVeil onPress={() => setShown((m) => ({ ...m, [item.id]: true }))} /> : null}
      </View>
    );
  }, [
    activeIndex, screenFocused, shown, likeMap, saveMap, saveCounts, commentCounts, listHeight,
    handleLike, handleSave, handleLinkUp, handleVote, handleShare, hideAd, patchAd, openAdComments, handleUnlock, interested,
    isAuthenticated, navigation, headerHeight, chromeHidden, clearMode, playSpeed, user?.is_premium, noteDuration, adultLocked,
  ]);

  if (!loading && loadError && posts.length === 0) {
    return (
      <View style={[ss.container, { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 }]}>
        <StatusBar barStyle="light-content" backgroundColor="#000" />
        <Text style={ss.netTitle}>Can't reach Anonixx.</Text>
        <Text style={ss.netSub}>Check your connection and try again.</Text>
        <TouchableOpacity style={ss.netBtn} onPress={() => loadFeed(true)} activeOpacity={0.85}>
          <Text style={ss.netBtnText}>Try again</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // First load: a dark screen and the same loading line as a buffering video.
  if (loading && posts.length === 0) {
    return (
      <View style={ss.container} accessibilityLabel="Loading">
        <StatusBar barStyle="light-content" backgroundColor="#000" />
        <BufferLine />
      </View>
    );
  }

  return (
    <GestureDetector gesture={feedGestures}>
    <View style={ss.container}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />


      <FlatList
        ref={flatListRef}
        data={data}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        // Slides on screen re-render when likes / saves / counts change, not just on new data.
        extraData={renderItem}
        scrollEnabled={false}   // feedPan above drives it, so slides snap with no glide
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          if (h > 0 && h !== listHeight) setListHeight(h);
        }}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        getItemLayout={getItemLayout}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={viewabilityConfig}
        onEndReached={handleEndReached}
        onEndReachedThreshold={0.6}
        // Small window, unmounting off-screen slides, so few video decoders run at once.
        removeClippedSubviews
        maxToRenderPerBatch={2}
        windowSize={5}
        initialNumToRender={2}
      />

      {/* Solid header panel from the status bar to the icon row. */}
      <View style={[sw.header, { paddingTop: insets.top + rp(8) }]} pointerEvents="box-none">
        <Wordmark height={rs(23)} />
        <View style={sw.headerRight}>
          {isAuthenticated && user?.feed_location_scope && user.feed_location_scope !== 'off' && (
            <View style={sw.locationPill}>
              <MapPin size={rs(12)} color="#fff" />
              <Text style={sw.locationPillText}>{LOCATION_SCOPE_LABELS[user.feed_location_scope] || 'Nearby'}</Text>
            </View>
          )}
          {user?.is_admin && (
            <TouchableOpacity
              onPress={() => navigation.navigate('AdminDashboard')}
              style={[sw.headerBtn, sw.headerBtnAdmin]}
              hitSlop={HIT_SLOP}
              accessibilityLabel="Admin dashboard"
            >
              <ShieldCheck size={rs(18)} color={THEME.primary} />
            </TouchableOpacity>
          )}
          <TouchableOpacity onPress={() => navigation.navigate('Search')} style={sw.headerBtn} hitSlop={HIT_SLOP}>
            <Search size={rs(18)} color="#fff" />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setMenuVisible(true)} style={sw.headerBtn} hitSlop={HIT_SLOP} accessibilityLabel="Menu">
            <Menu size={rs(18)} color="#fff" />
          </TouchableOpacity>
        </View>
      </View>

      <WelcomeLine guest={!isAuthenticated && !linkedDropId} swiped={activeIndex > 0} top={insets.top + rp(28) + rs(34)} />
      <SwipeHint ready={data.length > 1} swiped={activeIndex > 0} top={insets.top + rp(92) + rs(34)} />
      <HeadsUp
        visible={headsUp && !isAuthenticated && !asking}
        onJoin={() => { answerAdult('yes'); setHeadsUp(false); openSignUp(navigation); }}
        onSignIn={() => { setHeadsUp(false); navigation.navigate('AuthNav', { screen: 'Login' }); }}
        onClose={() => setHeadsUp(false)}
      />
      <AgeQuestion visible={asking} first={activeIndex === 0} />
      <AdultsOnly
        mode={linkLock}
        onClose={() => setLinkLock(null)}
        onSignIn={() => { setLinkLock(null); navigation.navigate('AuthNav', { screen: 'Login' }); }}
      />

      <CommentBottomSheet
        visible={commentSheet.visible}
        postId={commentSheet.postId}
        isAuthenticated={isAuthenticated}
        navigation={navigation}
        isOwner={commentSheet.isOwner}
        focusId={commentSheet.focusId}
        onClose={() => setCommentSheet({ visible: false, postId: null, isOwner: false })}
        onCountChange={(count) => {
          if (commentSheet.adId) patchAd(commentSheet.adId, { comments_count: count });
          else if (commentSheet.postId) {
            touchedRef.current[commentSheet.postId] = Date.now();
            setCommentCounts((prev) => ({ ...prev, [commentSheet.postId]: count }));
          }
        }}
      />

      <AdminShareSheet
        post={adminShare}
        onClose={() => setAdminShare(null)}
        onShareFile={(p) => shareDropFile(p, showToast)}
        onShareVoice={(p) => shareVoiceVideo(p, showToast)}
        onShareLink={sharePost}
      />
      <PostMenuSheet
        menu={postMenu}
        saved={postMenu ? saveMap[postMenu.post.id] || false : false}
        onClose={() => setPostMenu(null)}
        onMoreLike={(p) => navigation.navigate('Search', { like: p.id })}
        onSave={(p) => handleSave(p.id)}
        onShare={handleShare}
        onCopyLink={async (p) => {
          if (!isAuthenticated) { askToSignIn(); return; }
          try { await Clipboard.setStringAsync(dropShareUrl(p.id, 'copy', await myInviteCode())); showToast({ type: 'success', message: 'Link copied.' }); } catch {}
        }}
        onClear={() => setClearMode(true)}
        onNotInterested={handleNotInterested}
        onReport={(p) => setReportPost(p)}
      />

      {clearMode && (
        <TouchableOpacity style={[sw.clearExit, { bottom: insets.bottom + rp(18) }]} onPress={() => setClearMode(false)} activeOpacity={0.8}>
          <Eye size={rs(15)} color="#fff" />
          <Text style={sw.clearExitText}>Show display</Text>
        </TouchableOpacity>
      )}

      <ReportSheet
        visible={!!reportPost}
        post={reportPost}
        onClose={() => setReportPost(null)}
        onBlocked={(p) => setPosts((prev) => prev.filter((x) => x.user_id !== p.user_id))}
      />

      <HamburgerMenu visible={menuVisible} onClose={() => setMenuVisible(false)} navigation={navigation} />
    </View>
    </GestureDetector>
  );
}

// ─── SLIDE STYLES (ported from MediaFeedScreen.jsx) ───────────────
const ss = StyleSheet.create({
  veil: { alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: 'rgba(11,15,24,0.55)' },
  veilIc: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  veilTitle: { color: '#fff', fontSize: 20, fontFamily: 'DMSans-Bold' },
  veilTap: { color: 'rgba(255,255,255,0.7)', fontSize: 14, fontFamily: 'DMSans-SemiBold' },
  container: { flex: 1, backgroundColor: '#000' },
  netTitle: { color: '#fff', fontSize: 20, fontWeight: '700', textAlign: 'center' },
  netSub: { color: 'rgba(255,255,255,0.6)', fontSize: 14, textAlign: 'center', marginTop: 8 },
  netBtn: { marginTop: 20, backgroundColor: THEME.primary, borderRadius: 24, paddingHorizontal: 28, paddingVertical: 12 },
  netBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  slide: { width, height: '100%', backgroundColor: '#000' },
  gradientTop: { position: 'absolute', top: 0, left: 0, right: 0, height: 140, zIndex: 1 },
  gradientBottom: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 340, zIndex: 1 },
  // Rail sits just above the tab bar.
  rail: {
    position: 'absolute', right: 10, bottom: 14, width: 54, alignItems: 'center', gap: 16, zIndex: 10,
    paddingVertical: 10, borderRadius: 28, backgroundColor: 'rgba(10,12,20,0.42)',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)',
  },
  railMarked: { bottom: 34 },   // room for the Anonixx mark under it
  pauseBadge: {
    position: 'absolute', top: '50%', alignSelf: 'center', alignItems: 'center', justifyContent: 'center', zIndex: 9,
    shadowColor: '#ff634a', shadowOpacity: 0.55, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 8,
  },
  actionBtn: { alignItems: 'center', gap: 5 },
  lockTint: { backgroundColor: 'rgba(6,8,14,0.55)' },
  lockCenter: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 40, paddingBottom: 60 },
  lockIcon: {
    width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,99,74,0.22)', borderWidth: 1.5, borderColor: 'rgba(255,99,74,0.6)', marginBottom: 14,
  },
  lockTitle: { color: '#fff', fontSize: 20, fontWeight: '800', textAlign: 'center' },
  lockSub: { color: 'rgba(255,255,255,0.75)', fontSize: 13, textAlign: 'center', marginTop: 6, marginBottom: 18 },
  lockBtn: {
    minWidth: 220, paddingVertical: 14, paddingHorizontal: 22, borderRadius: 999, alignItems: 'center',
    backgroundColor: THEME.primary,
  },
  lockBtnText: { color: '#fff', fontSize: 15, fontWeight: '800', letterSpacing: 0.3 },
  paidPill: {
    position: 'absolute', left: 14, zIndex: 11, flexDirection: 'row', alignItems: 'center', gap: 5,
    paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999,
    backgroundColor: 'rgba(10,12,20,0.6)', borderWidth: 1, borderColor: 'rgba(255,99,74,0.55)',
  },
  paidPillText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  actionCount: { fontSize: 11, fontWeight: '800', color: '#fff', letterSpacing: 0.3 },
  shareTip: {
    position: 'absolute', right: '100%', top: '50%', marginRight: 10, marginTop: -17,
    width: 176, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center',
    backgroundColor: THEME.surface, borderWidth: 1, borderColor: 'rgba(37,211,102,0.5)',
  },
  shareTipText: { color: THEME.text, fontSize: 13, fontWeight: '700' },
  // Caption column sits near the bottom, level with the rail.
  bottomInfo: { position: 'absolute', bottom: 20, left: 16, right: 76, zIndex: 10 },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  authorMeta: { flex: 1 },
  authorName: { fontSize: 15, fontWeight: '800', color: '#fff', letterSpacing: 0.2 },
  timeAgo: { fontSize: 11, color: 'rgba(255,255,255,0.5)', marginTop: 1 },
  // Admin captions (option D): a calm warm-white body under a serif-italic hook —
  // same type as the website's feed (Web/app/feedparity.css).
  contentText: {
    fontSize: 15, lineHeight: 21, color: 'rgba(255,255,255,0.9)', marginBottom: 10,
    textShadowColor: 'rgba(0,0,0,0.75)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4,
  },
  captionHook: {
    fontFamily: 'Fraunces-SemiBoldItalic', fontSize: 17, lineHeight: 22, color: '#fff', letterSpacing: -0.1,
    textShadowColor: 'rgba(0,0,0,0.9)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 6,
  },
  moreText: { color: '#fff', fontWeight: '800' },   // reads as part of the caption
  offerWrap: { marginTop: 8, gap: 4, alignItems: 'flex-start' },
  offerBtn: { height: 36, paddingHorizontal: 16, borderRadius: 999, backgroundColor: THEME.primary, justifyContent: 'center' },
  offerBtnText: { color: '#fff', fontSize: 14, fontFamily: 'DMSans-Bold' },
  offerNote: { color: 'rgba(255,255,255,0.75)', fontSize: 11, textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 4 },
  // Progress shown as a 3px line between the rail and the caption.
  progressWrap: {
    position: 'absolute', bottom: 4, left: 0, right: 0, height: 3,
    backgroundColor: 'rgba(255,255,255,0.18)', zIndex: 10,
  },
  progressFill: { height: '100%', backgroundColor: THEME.primary },
  bufferLine: { position: 'absolute', bottom: 4, left: 0, right: 0, height: 2, backgroundColor: '#fff', zIndex: 11 },
  // Drag-to-scrub: a taller invisible strip catches the finger; while dragging, the line
  // thickens, gets a thumb, and the time shows large in the middle.
  scrubHit: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 18, zIndex: 9 },
  progressWrapOn: { height: 6, bottom: 3, backgroundColor: 'rgba(255,255,255,0.3)' },
  scrubThumb: {
    position: 'absolute', right: -7, top: -4, width: 14, height: 14, borderRadius: 7,
    backgroundColor: '#fff', shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 3,
  },
  scrubTime: {
    position: 'absolute', left: 0, right: 0, bottom: '22%', textAlign: 'center', zIndex: 11,
    color: 'rgba(255,255,255,0.7)', fontSize: rf(26), fontWeight: '800', fontVariant: ['tabular-nums'],
    textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 10,
  },
  scrubTimeNow: { color: '#fff' },
  fastPill: {
    position: 'absolute', top: rp(96), alignSelf: 'center', zIndex: 11,
    paddingHorizontal: rp(14), paddingVertical: rp(6), borderRadius: RADIUS.full, backgroundColor: 'rgba(10,12,20,0.6)',
  },
  fastText: { color: '#fff', fontSize: FONT.sm, fontWeight: '800' },
});

const as = StyleSheet.create({
  waveCenter: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', paddingRight: 56, paddingBottom: 60 },
  best: { position: 'absolute', top: '50%', width: 9, height: 9, marginLeft: -4.5, marginTop: -4.5, borderRadius: 4.5, backgroundColor: '#FF634A', borderWidth: 2, borderColor: '#fff' },
});

// ─── New-to-this-screen styles ────────────────────────────────────
const sw = StyleSheet.create({
  liveRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: rp(6), marginTop: rp(8), marginBottom: rp(2) },
  liveChip: {
    fontSize: rf(11), fontWeight: '700', color: '#fff', overflow: 'hidden',
    backgroundColor: 'rgba(0,0,0,0.38)', paddingHorizontal: rp(9), paddingVertical: rp(4), borderRadius: 999,
  },
  liveChipHot: { backgroundColor: 'rgba(255,99,74,0.88)' },
  liveExtend: { backgroundColor: '#fbbf24', paddingHorizontal: rp(10), paddingVertical: rp(4), borderRadius: 999 },
  liveExtendText: { fontSize: rf(11), fontWeight: '800', color: '#3a2400' },

  // Author avatar at the top of the rail, above Like.
  railAvatarRing: {
    width: rs(40), height: rs(40), borderRadius: rs(20),
    borderWidth: 1.5, borderColor: RAIL_TINTS.avatar.line, overflow: 'hidden',
    backgroundColor: 'rgba(10,12,18,0.5)', marginBottom: rp(2),
  },



  promoSlide: { alignItems: 'center', justifyContent: 'center', backgroundColor: THEME.background },
  promoCenter: { width: '100%', paddingHorizontal: rp(4) },

  linkUpWrap: {
    marginTop: rp(6), alignSelf: 'flex-start', width: rs(280), maxWidth: '100%', borderRadius: RADIUS.full,
    shadowColor: THEME.primary, shadowOffset: { width: 0, height: rs(5) }, shadowOpacity: 0.55, shadowRadius: rs(12), elevation: 6,
  },
  linkUpBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: rp(8),
    paddingVertical: rp(12), paddingHorizontal: rp(18), borderRadius: RADIUS.full,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.28)',
  },
  knockedBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: rp(8),
    paddingVertical: rp(12), paddingHorizontal: rp(18), backgroundColor: 'rgba(0,0,0,0.55)',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.28)', shadowOpacity: 0, elevation: 0,
  },
  linkUpBtnText: { flexShrink: 1, fontSize: FONT.sm, fontWeight: '800', color: '#fff', letterSpacing: 0.1 },
  linkUpHeart: { fontSize: rf(15) },


  pollSlideCenter: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: rp(20) },

  // Multi-image carousel dots — sits just under the top safe area, clear
  // of the bottom caption/rail chrome that already owns the lower third.
  imageDotsRow: {
    position: 'absolute', top: rp(10), left: 0, right: 0,
    flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: rp(5),
  },
  imageDot: {
    width: rs(5), height: rs(5), borderRadius: rs(2.5),
    backgroundColor: 'rgba(255,255,255,0.4)',
  },
  imageDotActive: { backgroundColor: '#fff', width: rs(14) },
  imageDotsCount: {
    fontSize: rf(11), fontWeight: '700', color: '#fff', marginLeft: rp(3), fontVariant: ['tabular-nums'],
    textShadowColor: 'rgba(0,0,0,0.6)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3,
  },

  header: {
    position: 'absolute', top: 0, left: 0, right: 0, zIndex: 100,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: rp(16), paddingBottom: rp(12),
    backgroundColor: THEME.surface,
    borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.07)',
    shadowColor: '#000', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.35, shadowRadius: 16, elevation: 24,
  },
  hint: {
    position: 'absolute', left: 0, right: 0, zIndex: 40,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: rp(6),
  },
  hintTrack: { height: rs(40), width: rs(22), alignItems: 'center', justifyContent: 'center' },
  hintTrail: {
    position: 'absolute', top: rs(2), bottom: rs(22), width: rs(3), borderRadius: rs(2),
    backgroundColor: 'rgba(255,255,255,0.35)', transformOrigin: 'bottom',
  },
  hintText: {
    color: '#fff', fontSize: rf(13), fontWeight: '700', overflow: 'hidden',
    paddingHorizontal: rp(12), paddingVertical: rp(6), borderRadius: 999, backgroundColor: 'rgba(7,10,17,0.6)',
  },
  welcome: {
    position: 'absolute', left: rp(16), right: rp(16), zIndex: 99, minHeight: rs(44),
    flexDirection: 'row', alignItems: 'center', gap: rp(10), paddingLeft: rp(14), paddingRight: rp(4), paddingVertical: rp(6),
    borderRadius: rs(14), backgroundColor: 'rgba(21,25,36,0.94)', borderWidth: 1, borderColor: 'rgba(255,99,74,0.28)',
  },
  welcomeText: { flex: 1, color: THEME.text, fontSize: rf(13), fontFamily: 'DMSans-SemiBold' },
  welcomeClose: { width: rs(36), height: rs(36), alignItems: 'center', justifyContent: 'center' },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: rp(10) },
  headerBtn: {
    width: rs(34), height: rs(34), borderRadius: rs(17), backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)',
  },
  headerBtnAdmin: { backgroundColor: 'rgba(255,99,74,0.14)', borderColor: 'rgba(255,99,74,0.45)' },
  clearExit: {
    position: 'absolute', alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: rp(6),
    paddingHorizontal: rp(14), paddingVertical: rp(8), borderRadius: RADIUS.full,
    backgroundColor: 'rgba(0,0,0,0.45)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)',
  },
  clearExitText: { color: '#fff', fontSize: rf(13), fontWeight: '600' },
  locationPill: {
    flexDirection: 'row', alignItems: 'center', gap: rp(4), paddingHorizontal: rp(10), paddingVertical: rp(6),
    borderRadius: RADIUS.full, backgroundColor: 'rgba(0,0,0,0.35)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)',
  },
  locationPillText: { fontSize: rf(11), fontWeight: '600', color: '#fff' },

});
