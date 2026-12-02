/** A feed ad that scrolls like a drop (web twin: Web/components/AdDrop.tsx): full-screen media, the
 * advertiser on the rail, likes, comments and shares, the caption with a "Ad" tag and a
 * full-width button. Double tap likes; hold for "Not interested". Taps go through /ads/{id}/go so they're counted. */
import React, { useEffect, useRef } from 'react';
import { Image, Linking, Share, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { GestureDetector } from 'react-native-gesture-handler';
import { VideoView, useVideoPlayer } from 'expo-video';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ChevronRight, Heart, MessageSquareMore, Share2 } from 'lucide-react-native';
import { API_BASE_URL } from '../../config/api';
import { getDeviceId } from '../../utils/deviceId';
import { splitHook } from '../../utils/captionHook';
import { confirm } from '../../utils/confirm';
import { T } from '../../utils/theme';
import { rf, rp, rs } from '../../utils/responsive';
import AuthorAvatar from '../common/AuthorAvatar';
import { ActionBtn, RAIL_TINTS } from './RailButtons';
import { HeartBursts, useDoubleTapLike } from './DoubleTapLike';

const LOGO = require('../../../assets/icon.png');

function timeZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch { return null; }
}

export async function adHeaders() {
  const [token, device] = await Promise.all([AsyncStorage.getItem('token'), getDeviceId().catch(() => null)]);
  const tz = timeZone();
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(device ? { 'X-Device-Id': device } : {}), ...(tz ? { 'X-Tz': tz } : {}),
  };
}

async function track(ad, type) {
  try {
    await fetch(`${API_BASE_URL}/api/v1/ads/${ad.id}/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await adHeaders()) },
      body: JSON.stringify({ type, variant: ad.variant ?? null }),
    });
  } catch { /* offline: the count is skipped */ }
}

const external = (ad) => /^https?:\/\//.test(ad.link_url);

// The tap is counted here (with the viewer and version), so the tracking link skips its own count (c=0).
async function open(ad) {
  track(ad, 'tap');
  if (external(ad)) {
    const device = await getDeviceId().catch(() => '');
    Linking.openURL(`${API_BASE_URL}/api/v1/ads/${ad.id}/go?v=${encodeURIComponent(device || '')}&c=0`).catch(() => {});
    return;
  }
  Linking.openURL(ad.link_url).catch(() => {});
}

function AdVideo({ uri, playing }) {
  const player = useVideoPlayer(uri, (p) => { p.loop = true; p.muted = true; });
  useEffect(() => { if (playing) player.play(); else player.pause(); }, [playing, player]);
  return <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} />;
}

export default function AdDrop({ ad, isActive, onHide, onComment, onPatch, topInset = 0 }) {
  const counted = useRef(false);
  const parts = splitHook(ad.title);
  const name = ad.advertiser_name || 'Anonixx';

  useEffect(() => {
    if (isActive && !counted.current) { counted.current = true; track(ad, 'seen'); }
  }, [isActive, ad.id]);

  const like = () => {
    const on = !ad.liked;
    track(ad, on ? 'like' : 'unlike');
    onPatch?.(ad.id, { liked: on, likes_count: Math.max(0, (ad.likes_count || 0) + (on ? 1 : -1)) });
  };

  const share = async () => {
    const url = external(ad) ? `${API_BASE_URL}/api/v1/ads/${ad.id}/go` : ad.link_url;
    try {
      const r = await Share.share({ message: url, url });
      if (r.action === Share.sharedAction) {
        track(ad, 'share');
        onPatch?.(ad.id, { shares_count: (ad.shares_count || 0) + 1 });
      }
    } catch { /* share sheet closed */ }
  };

  const menu = async () => {
    const hide = await confirm({ title: `Ad by ${name}`, confirmLabel: 'Not interested', cancelLabel: 'Cancel' });
    if (hide) { track(ad, 'hide'); onHide?.(ad.id); }
  };

  const likedRef = useRef(!!ad.liked);
  likedRef.current = !!ad.liked;
  const { gesture, hearts, removeHeart } = useDoubleTapLike({
    onSingle: null,
    onDoubleLike: () => { if (!likedRef.current) { likedRef.current = true; like(); } },
    onLong: menu,
  });

  const cover = ad.media_type === 'video' ? ad.cover_url : ad.media_url;
  const avatarSize = rs(40);

  return (
    <View style={st.slide} accessibilityLabel={`Ad by ${name}`}>
      {ad.media_type === 'video' && ad.media_url ? (
        <AdVideo uri={ad.media_url} playing={isActive} />
      ) : cover ? (
        <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} resizeMode="cover" />
      ) : null}
      <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0.45)', 'transparent']} style={[st.shadeTop, { height: topInset + rp(80) }]} />
      <LinearGradient pointerEvents="none" colors={['transparent', 'rgba(0,0,0,0.35)', 'rgba(0,0,0,0.82)']} style={st.shade} />
      <GestureDetector gesture={gesture}>
        <View style={StyleSheet.absoluteFill} collapsable={false} />
      </GestureDetector>
      <HeartBursts hearts={hearts} color={RAIL_TINTS.like.ca} onDone={removeHeart} />

      <View style={st.rail}>
        <TouchableOpacity onPress={() => open(ad)} activeOpacity={0.8} accessibilityLabel={`Open ${name}`}>
          <View style={[st.avatar, { width: avatarSize, height: avatarSize, borderRadius: avatarSize / 2 }]}>
            {ad.advertiser_avatar || ad.ad_type !== 'house' ? (
              <AuthorAvatar uri={ad.advertiser_avatar} seed={ad.advertiser_id || ad.id} name={name} gender={ad.advertiser_gender} />
            ) : (
              <Image source={LOGO} style={StyleSheet.absoluteFill} />
            )}
          </View>
        </TouchableOpacity>
        <ActionBtn
          tint="like" active={!!ad.liked} count={ad.likes_count || 0} onPress={like}
          icon={<Heart size={28} color="#fff" fill={ad.liked ? T.primary : 'none'} />}
        />
        <ActionBtn tint="comment" count={ad.comments_count || 0} onPress={() => onComment?.(ad)} icon={<MessageSquareMore size={28} color="#fff" />} />
        <ActionBtn tint="share" count={ad.shares_count || 0} onPress={share} icon={<Share2 size={28} color="#fff" />} />
      </View>

      <View style={st.foot}>
        <TouchableOpacity onPress={() => open(ad)} activeOpacity={0.8}>
          <Text style={st.name} numberOfLines={1}>{name}</Text>
        </TouchableOpacity>
        <Text style={st.cap} numberOfLines={3}>
          {parts ? <><Text style={st.hook}>{parts.hook}{parts.rest ? '\n' : ''}</Text>{parts.rest}</> : ad.title}
        </Text>
        <View style={st.tag}><Text style={st.tagText}>Ad</Text></View>
        <TouchableOpacity style={st.cta} onPress={() => open(ad)} activeOpacity={0.85}>
          <Text style={st.ctaText} numberOfLines={1}>{ad.cta || 'Check it out'}</Text>
          <ChevronRight size={rs(17)} color="#fff" strokeWidth={2.4} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  slide: { flex: 1, backgroundColor: T.background, overflow: 'hidden' },
  shadeTop: { position: 'absolute', left: 0, right: 0, top: 0 },
  shade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 340 },
  rail: {
    position: 'absolute', right: 10, bottom: 14, width: 54, alignItems: 'center', gap: 16, zIndex: 10,
    paddingVertical: 10, borderRadius: 28, backgroundColor: 'rgba(10,12,20,0.42)',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)',
  },
  avatar: {
    borderWidth: 1.5, borderColor: RAIL_TINTS.avatar.line, overflow: 'hidden',
    backgroundColor: 'rgba(10,12,18,0.5)', marginBottom: rp(2),
  },
  foot: { position: 'absolute', left: rp(14), right: 78, bottom: rp(18) },
  name: { color: '#fff', fontSize: rf(16), fontWeight: '800', marginBottom: rp(4), textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 3, textShadowOffset: { width: 0, height: 1 } },
  cap: { color: 'rgba(246,230,236,0.92)', fontSize: rf(15), lineHeight: rf(21) },
  hook: { fontFamily: 'Fraunces-SemiBoldItalic', fontSize: rf(17), lineHeight: rf(23), color: '#fff' },
  tag: { alignSelf: 'flex-start', marginTop: rp(8), paddingHorizontal: rp(9), paddingVertical: rp(2), borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.18)' },
  tagText: { color: 'rgba(255,255,255,0.9)', fontSize: rf(11.5), fontWeight: '700', letterSpacing: 0.2 },
  cta: {
    marginTop: rp(12), flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: rp(4),
    paddingHorizontal: rp(22), paddingVertical: rp(12), borderRadius: 999, backgroundColor: T.primary,
  },
  ctaText: { flexShrink: 1, color: '#fff', fontSize: rf(14), fontWeight: '800' },
});
