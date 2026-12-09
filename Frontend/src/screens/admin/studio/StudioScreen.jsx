/** Post Studio for admins: pick or record → edit → post, like TikTok. Same flow, tools and drafts as
 * the website's /admin/post (components/admin/studio). */
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as VideoThumbnails from 'expo-video-thumbnails';
import {
  ArrowLeft, BarChart3, FileText, Images, Mic, Trash2, Upload, Video,
} from 'lucide-react-native';
import { useToast } from '../../../components/ui/Toast';
import { Alert } from '../../../utils/confirm';
import { backToMain } from '../../../utils/backToMain';
import { countryHeader } from '../../../utils/country';
import { uploadToR2 } from '../../../utils/upload';
import { streamEnabled, uploadToStream, queueDrop, STREAM_DIRECT_MAX_BYTES } from '../../../utils/streamVideo';
import { MAX_CLIP_SECONDS } from '../../../utils/videoEdit';
import { rf, rs, SPACING, RADIUS, HIT_SLOP } from '../../../utils/responsive';
import T from '../../../utils/theme';
import StudioEdit from './StudioEdit';
import StudioPhotos from './StudioPhotos';
import StudioPost from './StudioPost';
import { deleteDraft, listDrafts, openDraft, saveDraft, uploadMedia } from './drafts';
import { dropFields } from '../../../utils/captionAi';
import { MAX_PHOTOS, PAID_PREVIEW_SECONDS, authed, blank, clipLength, mediaOf, uid } from './model';

const FORMATS = [
  ['video', 'Video', Video], ['photo', 'Photos', Images], ['text', 'Text', FileText], ['voice', 'Audio', Mic], ['poll', 'Poll', BarChart3],
];

export default function StudioScreen({ navigation }) {
  const { showToast } = useToast();
  const [st, setSt] = useState(blank());
  const set = useCallback((fn) => setSt(fn), []);
  const [step, setStep] = useState('pick');
  const [draftId, setDraftId] = useState(null);
  const [drafts, setDrafts] = useState([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [isSuper, setIsSuper] = useState(false);
  const [canStream, setCanStream] = useState(false);
  const [paid, setPaid] = useState(0);
  const [bestTimes, setBestTimes] = useState([]);
  const [offerMeta, setOfferMeta] = useState(null);

  useEffect(() => {
    authed('/admin/me').then((d) => {
      setIsSuper(!!d.is_super_admin);
      if (d.is_super_admin) authed('/ads/admin/interests').then(setOfferMeta).catch(() => {});
    }).catch(() => {});
    streamEnabled().then(setCanStream).catch(() => {});
    listDrafts().then(setDrafts).catch(() => {});
    const tz = -new Date().getTimezoneOffset();
    authed(`/admin/insights/best-times?days=28&tz=${tz}`).then((r) => setBestTimes(r.enough_data ? r.suggestions.slice(0, 3) : [])).catch(() => {});
  }, []);

  const total = clipLength(st.clip);

  const add = (items) => {
    if (!items.length) return;
    const kind = st.format === 'photo' ? 'image' : 'video';
    const room = kind === 'image' ? MAX_PHOTOS - st.photos.length : 1;
    if (kind === 'image' && items.length > room) setError('Only 9 photos fit. Extras were skipped.');
    const media = items.slice(0, Math.max(0, room)).map((a) => ({ id: uid(), kind, url: a.uri, duration: a.duration || 0, w: a.width || 0, h: a.height || 0, size: a.size || 0 }));
    if (!media.length) return;
    set((x) => ({
      ...x,
      media: kind === 'video' ? media : [...x.media, ...media],
      clip: kind === 'video' ? { media: media[0].id, start: 0, end: Math.min(media[0].duration || MAX_CLIP_SECONDS, MAX_CLIP_SECONDS) } : x.clip,
      layers: kind === 'video' ? [] : x.layers,
      photos: kind === 'image' ? [...x.photos, ...media.map((m) => m.id)] : x.photos,
    }));
    setStep('edit');
  };

  const browse = async () => {
    setError('');
    const video = st.format === 'video';
    const r = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: video ? ['videos'] : ['images'],
      allowsMultipleSelection: !video,
      selectionLimit: video ? 1 : MAX_PHOTOS,
      quality: 0.85,
      videoMaxDuration: 600,
    });
    if (r.canceled) return;
    add(r.assets.map((a) => ({ uri: a.uri, duration: (a.duration || 0) / 1000, width: a.width, height: a.height, size: a.fileSize || 0 })));
  };

  const chooseFormat = (f) => {
    if (f === 'voice') { navigation.navigate('DropsRecord', {}); return; }
    setSt((x) => ({ ...blank(f), text: x.text, sound: x.sound }));
    setError('');
  };

  const loadDraft = async (id) => {
    setBusy('Opening draft…');
    try {
      const d = await openDraft(id);
      setSt(d);
      setDraftId(id);
      setStep(d.format === 'video' || d.format === 'photo' ? 'edit' : 'post');
    } catch (e) { setError(e.message); } finally { setBusy(''); }
  };

  const keep = async () => {
    setError('');
    try {
      const r = await saveDraft(st, draftId, setBusy);
      setDraftId(r.id);
      setSt(r.state);
      showToast({ type: 'success', title: 'Draft saved.' });
    } catch (e) { setError(e.message); } finally { setBusy(''); }
  };

  const opts = st.options.map((o) => o.trim()).filter(Boolean);
  const blocker =
    st.format === 'video' ? (!st.clip ? 'Add a video.' : total < 1 ? 'The video must be at least a second long.' : total > MAX_CLIP_SECONDS + 0.5 ? 'Trim the video to 3 minutes or less.' : '')
    : st.format === 'photo' ? (st.photos.length ? '' : 'Add a photo.')
    : st.format === 'text' ? (st.text.trim() ? '' : 'Write something to post.')
    : !st.question.trim() ? 'Ask a question.' : opts.length < 2 ? 'Add at least two options.' : '';
  const isOffer = isSuper && st.offer?.on && (st.format === 'video' || st.format === 'photo');
  const canPay = isSuper && canStream && st.format === 'video' && !isOffer;
  const offerBad = !isOffer ? ''
    : !st.offer.shop.trim() ? "Add the shop's name."
    : !/^https:\/\/[^\s/]+\.[^\s]+$/.test(st.offer.link.trim()) ? 'Paste the full https:// link from the affiliate program.'
    : !st.text.trim() ? 'Write a caption for the offer.'
    : '';

  // An affiliate offer: uploaded to R2 with its edit played live, then started as a Sponsored ad.
  const publishOffer = async (at) => {
    const layers = st.layers.filter((l) => l.text.trim()).map(({ id: _id, ...l }) => l);
    let media;
    if (st.format === 'video') {
      const clip = st.clip;
      const source = mediaOf(st, clip.media);
      const coverAt = Math.min(st.coverAt, Math.max(0, total - 0.05));
      let cover_url;
      setBusy('Making the cover…');
      try {
        const { uri } = await VideoThumbnails.getThumbnailAsync(source.url, { time: Math.round((clip.start + coverAt) * 1000), quality: 0.8 });
        cover_url = await uploadToR2(uri, 'image', 'image/jpeg');
      } catch { /* the ad falls back to the video */ }
      setBusy('Uploading the video…');
      media = {
        media_type: 'video', media_url: await uploadMedia(source),
        video_edit: { start: clip.start, end: clip.end, overlays: layers, volume: st.volume }, ...(cover_url ? { cover_url } : {}),
      };
    } else {
      setBusy('Uploading the photo…');
      media = { media_type: 'image', media_url: await uploadMedia(st.media.find((m) => m.id === st.photos[0])) };
    }
    const o = st.offer;
    setBusy(at ? 'Scheduling…' : 'Starting the offer…');
    await authed('/ads/admin', {
      body: {
        ad_type: 'affiliate', title: st.text.trim(), link_url: o.link.trim(), cta: o.cta, advertiser_name: o.shop.trim(),
        adult: o.adult, interests: o.interests, currency: o.currency,
        commission_pct: o.commission.trim() ? Number(o.commission) : null,
        starts_at: at, ends_at: o.until || null,
        ...(st.sound ? {
          sound_id: st.sound.id, sound_start: st.sound.start, sound_volume: st.sound.volume,
          sound_mute_original: st.format === 'video' && st.volume === 0,
        } : {}),
        ...media,
      },
    });
  };

  // AI captions read the source clip or the photos, so they're uploaded now; publishing reuses those copies.
  const analyseCaptions = async (tones, regenerate) => {
    if (st.format === 'photo') {
      const picked = st.photos.map((id) => st.media.find((m) => m.id === id)).filter(Boolean);
      if (!picked.length) throw new Error('Add a photo first.');
      const urls = [];
      for (const m of picked) {
        const remote = await uploadMedia(m);
        if (!m.remote) set((x) => ({ ...x, media: x.media.map((y) => (y.id === m.id ? { ...y, remote } : y)) }));
        urls.push(remote);
      }
      return authed('/caption-ai/analyse', { body: { images: urls, tones, regenerate } });
    }
    const clip = st.clip;
    const source = clip ? mediaOf(st, clip.media) : null;
    if (!clip || !source) throw new Error('Add a video first.');
    const url = await uploadMedia(source);
    if (!source.remote) set((x) => ({ ...x, media: x.media.map((m) => (m.id === source.id ? { ...m, remote: url } : m)) }));
    return authed('/caption-ai/analyse', { body: { media_url: url, start: clip.start, end: clip.end, tones, regenerate } });
  };

  const publish = async () => {
    if (blocker || offerBad) { setError(blocker || offerBad); return; }
    if (st.laterAt && new Date(st.laterAt).getTime() < Date.now() + 60e3) { setError('Pick a time at least a minute from now.'); return; }
    setError('');
    const at = st.laterAt || null;
    if (isOffer) {
      try {
        await publishOffer(at);
        if (draftId) deleteDraft(draftId).catch(() => {});
        showToast({ type: 'success', title: at ? 'Offer queued.' : 'Offer running.', message: 'It shows as Sponsored, after drops it fits.' });
        navigation.goBack();
      } catch (e) { setError(e.message); } finally { setBusy(''); }
      return;
    }
    try {
      const layers = st.layers.filter((l) => l.text.trim()).map(({ id: _id, ...l }) => l);
      let media = {};
      let stream = null;
      if (st.format === 'video') {
        const clip = st.clip;
        const source = mediaOf(st, clip.media);
        const coverAt = Math.min(st.coverAt, Math.max(0, total - 0.05));
        let cover_url;
        setBusy('Making the cover…');
        try {
          const { uri } = await VideoThumbnails.getThumbnailAsync(source.url, { time: Math.round((clip.start + coverAt) * 1000), quality: 0.8 });
          cover_url = await uploadToR2(uri, 'image', 'image/jpeg');
        } catch { /* the feed falls back to the video */ }
        const edit = { start: clip.start, end: clip.end, overlays: layers, volume: st.volume };
        // Stream (within its one-request upload limit) cuts and watermarks it; otherwise R2 with the trim played live.
        if (canStream && !source.remote && (!source.size || source.size <= STREAM_DIRECT_MAX_BYTES)) {
          setBusy('Uploading the video…');
          stream = { uid: await uploadToStream(source.url), start: clip.start, end: clip.end };
          media = { media_type: 'video', video_edit: edit, ...(cover_url ? { cover_url } : {}) };
        } else {
          setBusy('Uploading the video…');
          media = { media_type: 'video', media_url: await uploadMedia(source), video_edit: edit, ...(cover_url ? { cover_url } : {}) };
        }
      } else if (st.format === 'photo') {
        const out = [];
        for (let i = 0; i < st.photos.length; i++) {
          setBusy(`Uploading photo ${i + 1} of ${st.photos.length}…`);
          out.push(await uploadMedia(st.media.find((m) => m.id === st.photos[i])));
        }
        media = out.length > 1 ? { images: out, ...(st.photoSeconds ? { images_auto: st.photoSeconds } : {}) } : { media_type: 'image', media_url: out[0] };
      } else if (st.format === 'poll') {
        media = { poll: { question: st.question.trim(), options: opts.slice(0, 4) } };
      }

      const body = {
        kind: 'confession',
        confession: st.text.trim() || (st.format === 'poll' ? st.question.trim() : undefined),
        font_style: 'classic',
        sensitivity: st.mature ? 'mature' : 'general',
        publisher_opt_in: st.share,
        ...(st.format === 'video' && st.guestPreview && !paid ? { guest_preview: true } : {}),
        ...(st.sound ? {
          sound_id: st.sound.id, sound_auto: st.sound.auto, sound_start: st.sound.start, sound_volume: st.sound.volume,
          sound_mute_original: st.format === 'video' && st.volume === 0,
        } : {}),
        ...(isSuper && st.promo ? { promo_kind: st.promo, promo_hours: st.promoHours } : {}),
        ...(st.format === 'video' || st.format === 'photo' ? dropFields(st.ai, st.text) : {}),
        ...(canPay && paid && stream ? { paywall_price: paid, preview_seconds: PAID_PREVIEW_SECONDS } : {}),
        ...media,
      };

      setBusy(at ? 'Scheduling…' : 'Posting…');
      if (stream || at) {
        await queueDrop(body, { publishAt: at, stream });
      } else {
        await authed('/drops', { body, headers: countryHeader() });
      }
      if (draftId) deleteDraft(draftId).catch(() => {});
      showToast({
        type: 'success',
        title: at ? 'Queued.' : stream ? 'Almost out there.' : "It's live.",
        message: at ? `Goes live ${new Date(at).toLocaleString(undefined, { weekday: 'long', hour: 'numeric', minute: '2-digit' })}.` : stream ? 'Polishing your video. It posts in a minute or two.' : 'Posted as Anonixx.',
      });
      backToMain(navigation, { refreshFeed: true });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };

  const hasWork = st.clip || st.photos.length || st.text.trim() || st.question.trim();
  const back = () => {
    setError('');
    if (step === 'post' && (st.format === 'video' || st.format === 'photo')) { setStep('edit'); return; }
    if (step === 'pick') { navigation.goBack(); return; }
    if (!hasWork) { setSt(blank(st.format)); setStep('pick'); return; }
    Alert.alert('Leave this drop?', 'Unsaved changes are lost. Save a draft to keep them.', [
      { text: 'Stay', style: 'cancel' },
      { text: 'Leave', style: 'destructive', onPress: () => { setSt(blank(st.format)); setDraftId(null); setStep('pick'); } },
    ]);
  };

  const next = () => {
    if (step === 'edit') { if (blocker) setError(blocker); else { setError(''); setStep('post'); } return; }
    publish();
  };

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <View style={s.top}>
        <TouchableOpacity style={s.round} onPress={back} hitSlop={HIT_SLOP} accessibilityLabel="Back"><ArrowLeft size={rs(20)} color={T.text} strokeWidth={2} /></TouchableOpacity>
        <Text style={s.title}>{step === 'pick' ? 'Post a drop' : step === 'edit' ? 'Edit' : 'Post'}</Text>
        {step !== 'pick' ? (
          <>
            <TouchableOpacity style={s.ghost} onPress={keep} disabled={!!busy}><Text style={s.ghostText}>Save draft</Text></TouchableOpacity>
            <TouchableOpacity style={[s.primary, !!busy && { opacity: 0.5 }]} onPress={next} disabled={!!busy}>
              {busy && step === 'post' ? <ActivityIndicator color="#fff" size="small" /> : <Text style={s.primaryText}>{step === 'edit' ? 'Next' : st.laterAt ? 'Schedule' : isOffer ? 'Run offer' : 'Post'}</Text>}
            </TouchableOpacity>
          </>
        ) : null}
      </View>
      {error || busy ? <Text style={[s.msg, error && s.msgBad]}>{error || busy}</Text> : null}

      {step === 'pick' ? (
        <ScrollView contentContainerStyle={s.pick}>
          <Text style={s.sub}>Free, no coins. Shows in the feed as Anonixx.</Text>
          <View style={s.formats}>
            {FORMATS.map(([id, label, Icon]) => (
              <TouchableOpacity key={id} style={[s.format, st.format === id && s.formatOn]} onPress={() => chooseFormat(id)}>
                <Icon size={rs(22)} color={st.format === id ? T.primary : T.textSecondary} strokeWidth={2} />
                <Text style={[s.formatText, st.format === id && { color: T.primary }]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <View style={s.drop}>
            <View style={s.dropIc}><Upload size={rs(26)} color={T.primary} strokeWidth={2} /></View>
            {st.format === 'video' || st.format === 'photo' ? (
              <>
                <Text style={s.dropTitle}>{st.format === 'video' ? 'Add a video' : 'Add photos'}</Text>
                <Text style={s.dropText}>{st.format === 'video' ? 'Up to 3 minutes; trim it next.' : 'Up to 9, swiped or played as a slideshow.'}</Text>
                <View style={s.dropRow}>
                  <TouchableOpacity style={s.primary} onPress={browse}><Text style={s.primaryText}>{st.format === 'video' ? 'Choose a video' : 'Choose photos'}</Text></TouchableOpacity>
                </View>
              </>
            ) : (
              <>
                <Text style={s.dropTitle}>{st.format === 'text' ? 'Words on a card' : 'A question with 2 to 4 answers'}</Text>
                <TouchableOpacity style={s.primary} onPress={() => setStep('post')}><Text style={s.primaryText}>Start</Text></TouchableOpacity>
              </>
            )}
          </View>
          {drafts.length ? (
            <View style={s.drafts}>
              <Text style={s.label}>Drafts</Text>
              {drafts.map((d) => (
                <View key={d.id} style={s.draft}>
                  <TouchableOpacity style={s.draftMain} onPress={() => loadDraft(d.id)}>
                    {d.thumb ? <Image source={{ uri: d.thumb }} style={s.draftThumb} /> : <View style={s.draftThumb} />}
                    <View style={{ flex: 1 }}>
                      <Text style={s.draftTitle} numberOfLines={1}>{d.title || 'Untitled'}</Text>
                      <Text style={s.sub}>{d.updated_at ? new Date(d.updated_at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''}</Text>
                    </View>
                  </TouchableOpacity>
                  <TouchableOpacity style={s.round} accessibilityLabel={`Delete draft ${d.title}`}
                    onPress={() => deleteDraft(d.id).then(() => setDrafts((l) => l.filter((x) => x.id !== d.id))).catch(() => {})}>
                    <Trash2 size={rs(16)} color={T.textSecondary} strokeWidth={2} />
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          ) : null}
        </ScrollView>
      ) : step === 'edit' ? (
        st.format === 'photo'
          ? <StudioPhotos s={st} set={set} onAdd={browse} />
          : <StudioEdit s={st} set={set} onError={setError} />
      ) : (
        <StudioPost s={st} set={set} isSuper={isSuper} offerMeta={offerMeta} paid={paid} onPaid={setPaid} canPay={canPay} bestTimes={bestTimes} analyse={analyseCaptions} />
      )}

    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.background },
  top: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm },
  title: { flex: 1, color: T.text, fontSize: rf(20), fontFamily: 'DMSans-Bold' },
  round: { width: rs(40), height: rs(40), borderRadius: rs(20), alignItems: 'center', justifyContent: 'center', backgroundColor: T.surface, borderWidth: 1, borderColor: T.border },
  primary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minWidth: rs(72), height: rs(40), paddingHorizontal: SPACING.md, borderRadius: 999, backgroundColor: T.primary },
  primaryText: { color: '#fff', fontSize: rf(14), fontFamily: 'DMSans-Bold' },
  ghost: { flexDirection: 'row', alignItems: 'center', gap: 6, height: rs(40), paddingHorizontal: SPACING.sm, borderRadius: 999, borderWidth: 1, borderColor: T.border },
  ghostText: { color: T.text, fontSize: rf(13), fontFamily: 'DMSans-Bold' },
  msg: { marginHorizontal: SPACING.md, padding: SPACING.sm, borderRadius: RADIUS.md, backgroundColor: T.surface, color: T.textSecondary, fontSize: rf(13), overflow: 'hidden' },
  msgBad: { color: T.danger },
  pick: { padding: SPACING.md, gap: SPACING.md, paddingBottom: SPACING.xxl },
  sub: { color: T.textSecondary, fontSize: rf(12) },
  formats: { flexDirection: 'row', gap: SPACING.xs },
  format: { flex: 1, alignItems: 'center', gap: 6, paddingVertical: SPACING.md, borderRadius: RADIUS.lg, backgroundColor: T.surface, borderWidth: 1, borderColor: T.border },
  formatOn: { backgroundColor: T.primaryDim, borderColor: T.primary },
  formatText: { color: T.textSecondary, fontSize: rf(12), fontFamily: 'DMSans-Bold' },
  drop: { alignItems: 'center', gap: SPACING.sm, padding: SPACING.lg, borderRadius: RADIUS.xl, backgroundColor: T.surface, borderWidth: 1.5, borderColor: T.borderStrong, borderStyle: 'dashed' },
  dropIc: { width: rs(56), height: rs(56), borderRadius: rs(18), alignItems: 'center', justifyContent: 'center', backgroundColor: T.primaryDim },
  dropTitle: { color: T.text, fontSize: rf(17), fontFamily: 'DMSans-Bold' },
  dropText: { color: T.textSecondary, fontSize: rf(13), textAlign: 'center' },
  dropRow: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.xs },
  drafts: { gap: SPACING.xs },
  label: { color: T.text, fontSize: rf(14), fontFamily: 'DMSans-Bold' },
  draft: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, padding: SPACING.sm, borderRadius: RADIUS.md, backgroundColor: T.surface, borderWidth: 1, borderColor: T.border },
  draftMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  draftThumb: { width: rs(40), height: rs(52), borderRadius: 8, backgroundColor: T.surfaceAlt },
  draftTitle: { color: T.text, fontSize: rf(14), fontFamily: 'DMSans-Bold' },
});
