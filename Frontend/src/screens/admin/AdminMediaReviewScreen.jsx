/** Member photos and videos are hidden from guests until checked here. Web twin: Web/components/admin/MediaReview.tsx. */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, Image, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Play } from 'lucide-react-native';

import { rs, rp, RADIUS } from '../../utils/responsive';
import { useToast } from '../../components/ui/Toast';
import T from '../../utils/theme';
import { apiFetch, AdminHeader, AdminPager, AllClear, a } from './adminShared';

const STATUSES = ['pending', 'safe', 'adult'];
const LIMIT = 20;

function Clip({ uri }) {
  const player = useVideoPlayer({ uri }, (p) => { p.loop = true; p.muted = true; p.play(); });
  return <VideoView player={player} style={st.media} nativeControls contentFit="contain" />;
}

const MediaCard = React.memo(({ item, busy, onDecide }) => {
  const [playing, setPlaying] = useState(false);
  const isVideo = item.media_type === 'video';
  const still = item.cover_url || item.images?.[0] || (isVideo ? null : item.media_url);
  return (
    <View style={a.card}>
      <View style={a.actionRow}>
        <View style={a.badge}><Text style={a.badgeText}>{item.media_type || 'photo'}</Text></View>
        <View style={a.badge}><Text style={a.badgeText}>{item.kind}</Text></View>
      </View>
      {isVideo && playing ? <Clip uri={item.media_url} /> : (
        <TouchableOpacity activeOpacity={0.9} disabled={!isVideo} onPress={() => setPlaying(true)}>
          {still ? <Image source={{ uri: still }} style={st.media} resizeMode="contain" /> : <View style={st.media} />}
          {isVideo ? <View style={st.play}><Play size={rs(28)} color="#fff" fill="#fff" /></View> : null}
        </TouchableOpacity>
      )}
      {item.images?.length > 1 ? <Text style={a.cardMeta}>{item.images.length} photos — the first is shown</Text> : null}
      {item.text ? <Text style={a.cardBody} numberOfLines={4}>{item.text}</Text> : null}
      <Text style={a.cardMeta}>{item.name}</Text>
      <View style={a.actionRow}>
        {item.review !== 'safe' ? (
          <TouchableOpacity style={a.btn} disabled={busy} onPress={() => onDecide(item, 'safe')} activeOpacity={0.85}>
            <Text style={[a.btnText, { color: '#10B981' }]}>Safe</Text>
          </TouchableOpacity>
        ) : null}
        {item.review !== 'adult' ? (
          <TouchableOpacity style={[a.btn, a.btnDanger]} disabled={busy} onPress={() => onDecide(item, 'adult')} activeOpacity={0.85}>
            <Text style={[a.btnText, { color: '#EF4444' }]}>Adult</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
});

export default function AdminMediaReviewScreen({ navigation }) {
  const { showToast } = useToast();
  const [status, setStatus] = useState('pending');
  const [skip, setSkip] = useState(0);
  const list = useRef(null);
  useEffect(() => { list.current?.scrollToOffset({ offset: 0, animated: false }); }, [skip]);
  const [data, setData] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    const r = await apiFetch(`/admin/media-review?status=${status}&skip=${skip}&limit=${LIMIT}`);
    if (r.ok) setData(r.data);
    else showToast({ type: 'error', message: 'Could not load photos and videos.' });
  }, [status, skip, showToast]);
  useEffect(() => { load(); }, [load]);

  const decide = useCallback(async (item, verdict) => {
    setBusyId(item.id);
    const r = await apiFetch(`/admin/media-review/${item.id}`, { method: 'POST', body: { verdict } });
    setBusyId(null);
    if (!r.ok) {
      showToast({ type: 'error', message: r.data?.detail || 'Could not save that.' });
      return;
    }
    setData((d) => (d ? { ...d, items: d.items.filter((x) => x.id !== item.id), total: d.total - 1, pending: d.pending - (status === 'pending' ? 1 : 0) } : d));
  }, [showToast, status]);

  return (
    <SafeAreaView style={a.safe} edges={['top']}>
      <AdminHeader title="Photos & videos" sub="Hidden from guests until you mark them safe or adult." onBack={() => navigation.goBack()} />
      <FlatList
        ref={list}
        data={data?.items || []}
        keyExtractor={(it) => it.id}
        contentContainerStyle={a.listContent}
        ListHeaderComponent={(
          <View style={{ gap: rp(8) }}>
            <Text style={a.cardBody}>
              Hidden from guests, the app stores and Google until you check them. Safe: everyone sees it. Adult: only verified 18+ members on the web.
              {data ? ` ${data.pending} waiting.` : ''}
            </Text>
            <View style={a.actionRow}>
              {STATUSES.map((s) => (
                <TouchableOpacity key={s} style={[a.btn, status === s && a.btnPrimary]} onPress={() => { setStatus(s); setSkip(0); setData(null); }}>
                  <Text style={[a.btnText, status === s && { color: '#fff' }]}>{s}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}
        ListEmptyComponent={!data ? <ActivityIndicator color={T.primary} style={{ marginTop: rs(40) }} /> : (
          <AllClear text={status === 'pending' ? 'Every photo and video is checked.' : 'None yet.'} />
        )}
        renderItem={({ item }) => <MediaCard item={item} busy={busyId === item.id} onDecide={decide} />}
        ListFooterComponent={data ? <AdminPager skip={data.skip} limit={data.limit} total={data.total} onSkip={setSkip} /> : null}
      />
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  media: { width: '100%', height: rs(320), borderRadius: RADIUS.md, backgroundColor: '#000' },
  play: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
});
