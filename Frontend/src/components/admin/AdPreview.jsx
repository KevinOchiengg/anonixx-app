/** A phone-sized picture of an ad as it shows in the feed (components/feed/AdDrop.jsx). Web twin: Web/components/admin/AdPreview.tsx. */
import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { VideoView, useVideoPlayer } from 'expo-video';
import { ChevronRight, Heart, MessageSquareMore, Share2 } from 'lucide-react-native';
import { splitHook } from '../../utils/captionHook';
import { formatPrice } from '../../utils/price';
import T from '../../utils/theme';

const LOGO = require('../../../assets/icon.png');
const W = 230;

function Clip({ uri }) {
  const player = useVideoPlayer(uri, (p) => { p.loop = true; p.muted = true; p.play(); });
  return <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} />;
}

const Stat = ({ Icon, n }) => (
  <View style={s.stat}>
    <Icon size={18} color="#fff" />
    <Text style={s.statText}>{n || 0}</Text>
  </View>
);

export default function AdPreview({ ad }) {
  const parts = splitHook(ad.title || '');
  const name = (ad.advertiser_name || '').trim() || 'Anonixx';
  return (
    <View style={s.phone}>
      {ad.media_url ? (
        ad.media_type === 'video' ? <Clip uri={ad.media_url} /> : <Image source={{ uri: ad.media_url }} style={StyleSheet.absoluteFill} />
      ) : (
        <View style={[StyleSheet.absoluteFill, s.empty]}><Text style={s.emptyText}>Add a photo or video</Text></View>
      )}
      <LinearGradient pointerEvents="none" colors={['transparent', 'rgba(0,0,0,0.82)']} style={s.shade} />
      <View style={s.rail}>
        <Image source={ad.advertiser_avatar ? { uri: ad.advertiser_avatar } : LOGO} style={s.logo} />
        <Stat Icon={Heart} n={ad.likes} />
        <Stat Icon={MessageSquareMore} n={ad.comments} />
        <Stat Icon={Share2} n={ad.shares} />
      </View>
      <View style={s.foot}>
        <Text style={s.name} numberOfLines={1}>{name}</Text>
        <Text style={s.cap} numberOfLines={3}>
          {ad.title
            ? (parts ? <><Text style={s.hook}>{parts.hook}{parts.rest ? '\n' : ''}</Text>{parts.rest}</> : ad.title)
            : <Text style={{ opacity: 0.5 }}>Your caption shows here</Text>}
        </Text>
        <View style={s.tag}><Text style={s.tagText}>Sponsored{ad.price ? ` · ${formatPrice(ad.price, ad.currency)}` : ''}</Text></View>
        <View style={s.cta}>
          <Text style={s.ctaText} numberOfLines={1}>{(ad.cta || '').trim() || 'Check it out'}</Text>
          <ChevronRight size={14} color="#fff" />
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  phone: { width: W, height: W * 16 / 9, borderRadius: 22, overflow: 'hidden', backgroundColor: '#000', borderWidth: 6, borderColor: '#111', alignSelf: 'center' },
  empty: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#0b0f18' },
  emptyText: { color: 'rgba(255,255,255,0.5)', fontSize: 12 },
  shade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '55%' },
  rail: {
    position: 'absolute', right: 6, bottom: 10, width: 40, paddingVertical: 8, alignItems: 'center', gap: 10, borderRadius: 22,
    backgroundColor: 'rgba(10,12,20,0.42)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)',
  },
  logo: { width: 28, height: 28, borderRadius: 14, borderWidth: 1.5, borderColor: 'rgba(198,240,138,0.4)' },
  stat: { alignItems: 'center', gap: 2 },
  statText: { color: '#fff', fontSize: 9, fontWeight: '800' },
  foot: { position: 'absolute', left: 10, right: 52, bottom: 12 },
  name: { color: '#fff', fontSize: 13, fontWeight: '800', marginBottom: 2 },
  cap: { color: 'rgba(246,230,236,0.92)', fontSize: 11, lineHeight: 15 },
  hook: { color: '#fff', fontWeight: '800' },
  tag: { alignSelf: 'flex-start', marginTop: 6, paddingHorizontal: 7, paddingVertical: 1, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.18)' },
  tagText: { color: '#fff', fontSize: 9, fontWeight: '700' },
  cta: { marginTop: 8, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, backgroundColor: T.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3 },
  ctaText: { flexShrink: 1, color: '#fff', fontSize: 11, fontWeight: '800' },
});
