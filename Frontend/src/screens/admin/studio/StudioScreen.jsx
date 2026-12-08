/** Post Studio for admins: pick or record → edit → post, like TikTok. Same flow, tools and drafts as
 * the website's /admin/post (components/admin/studio). */
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as VideoThumbnails from 'expo-video-thumbnails';
import {
  ArrowLeft, BarChart3, Camera, FileText, Images, Mic, Trash2, Upload, Video,
} from 'lucide-react-native';
import { useToast } from '../../../components/ui/Toast';
import { Alert } from '../../../utils/confirm';
import { backToMain } from '../../../utils/backToMain';
import { countryHeader } from '../../../utils/country';
import { uploadToR2 } from '../../../utils/upload';
import { streamEnabled, uploadToStream, queueDrop } from '../../../utils/streamVideo';
import { locate, MAX_CLIP_SECONDS } from '../../../utils/videoEdit';
import { rf, rs, SPACING, RADIUS, HIT_SLOP } from '../../../utils/responsive';
import T from '../../../utils/theme';
import StudioCamera from './StudioCamera';
import StudioEdit from './StudioEdit';
import StudioPhotos from './StudioPhotos';
import StudioPost from './StudioPost';
import { deleteDraft, listDrafts, openDraft, saveDraft, uploadMedia, uploadVoice } from './drafts';
import { MAX_PHOTOS, PAID_PREVIEW_SECONDS, authed, blank, totalLength, uid } from './model';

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
  const [camera, setCamera] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [isSuper, setIsSuper] = useState(false);
  const [canStream, setCanStream] = useState(false);
  const [paid, setPaid] = useState(0);
  const [bestTimes, setBestTimes] = useState([]);

  useEffect(() => {
    authed('/admin/me').then((d) => setIsSuper(!!d.is_super_admin)).catch(() => {});
    streamEnabled().then(setCanStream).catch(() => {});
    listDrafts().then(setDrafts).catch(() => {});
    const tz = -new Date().getTimezoneOffset();
    authed(`/admin/insights/best-times?days=28&tz=${tz}`).then((r) => setBestTimes(r.enough_data ? r.suggestions.slice(0, 3) : [])).catch(() => {});
  }, []);

  const total = totalLength(st.clips);

  const add = (items) => {
    if (!items.length) return;
    const kind = st.format === 'photo' ? 'image' : 'video';
    const room = kind === 'image' ? MAX_PHOTOS - st.photos.length : 10 - st.clips.length;
    if (items.length > room) setError(kind === 'image' ? 'Only 9 photos fit. Extras were skipped.' : 'Up to 10 clips fit. Extras were skipped.');
    const media = items.slice(0, Math.max(0, room)).map((a) => ({ id: uid(), kind, url: a.uri, duration: a.duration || 0, w: a.width || 0, h: a.height || 0 }));
    set((x) => ({
      ...x,
      media: [...x.media, ...media],
      clips: kind === 'video' ? [...x.clips, ...media.map((m) => ({ id: uid(), media: m.id, start: 0, end: Math.min(m.duration || MAX_CLIP_SECONDS, MAX_CLIP_SECONDS), speed: 1 }))] : x.clips,
      photos: kind === 'image' ? [...x.photos, ...media.map((m) => m.id)] : x.photos,
    }));
    setStep('edit');
  };

  const browse = async () => {
    setError('');
    const video = st.format === 'video';
    const r = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: video ? ['videos'] : ['images'],
      allowsMultipleSelection: true,
      selectionLimit: video ? 10 : MAX_PHOTOS,
      quality: 0.85,
      videoMaxDuration: 600,
    });
    if (r.canceled) return;
    add(r.assets.map((a) => ({ uri: a.uri, duration: (a.duration || 0) / 1000, width: a.width, height: a.height })));
  };

  const fromCamera = async (takes) => {
    setCamera(false);
    const items = [];
    for (const tk of takes) {
      let w = 0; let h = 0;
      try { const th = await VideoThumbnails.getThumbnailAsync(tk.uri, { time: 0, quality: 0.1 }); w = th.width; h = th.height; } catch { /* size unknown */ }
      items.push({ uri: tk.uri, duration: tk.seconds, width: w, height: h });
    }
    add(items);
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
    st.format === 'video' ? (!st.clips.length ? 'Add a clip.' : total < 1 ? 'The video must be at least a second long.' : total > MAX_CLIP_SECONDS + 0.5 ? 'Trim the video to 3 minutes or less.' : '')
    : st.format === 'photo' ? (st.photos.length ? '' : 'Add a photo.')
    : st.format === 'text' ? (st.text.trim() ? '' : 'Write something to post.')
    : !st.question.trim() ? 'Ask a question.' : opts.length < 2 ? 'Add at least two options.' : '';
  const single = st.clips.length === 1;
  const canPay = isSuper && canStream && st.format === 'video' && single;

  const publish = async () => {
    if (blocker) { setError(blocker); return; }
    if (st.laterAt && new Date(st.laterAt).getTime() < Date.now() + 60e3) { setError('Pick a time at least a minute from now.'); return; }
    setError('');
    const at = st.laterAt || null;
    try {
      const layers = st.layers.filter((l) => l.text.trim()).map(({ id: _id, ...l }) => l);
      let media = {};
      let stream = null;
      if (st.format === 'video') {
        const loc = locate(st.clips, Math.min(st.coverAt, Math.max(0, total - 0.05)));
        let cover_url;
        setBusy('Making the cover…');
        try {
          const cm = st.media.find((m) => m.id === st.clips[loc.i].media);
          const { uri } = await VideoThumbnails.getThumbnailAsync(cm.url, { time: Math.round(loc.fileT * 1000), quality: 0.8 });
          cover_url = await uploadToR2(uri, 'image', 'image/jpeg');
        } catch { /* the feed falls back to the video */ }
        let voice = null;
        if (st.voice) { setBusy('Uploading the voiceover…'); voice = { url: await uploadVoice(st.voice), volume: st.voice.volume }; }
        const c0 = st.clips[0];
        const base = { start: c0.start, end: c0.end, overlays: layers, filter: st.filter, volume: st.volume, voice };
        const useStream = single && canStream && !st.media.find((m) => m.id === c0.media)?.remote;
        if (useStream) {
          setBusy('Uploading the video…');
          const uidS = await uploadToStream(st.media.find((m) => m.id === c0.media).url);
          stream = { uid: uidS, start: c0.start, end: c0.end };
          media = { media_type: 'video', video_edit: { ...base, speed: c0.speed }, ...(cover_url ? { cover_url } : {}) };
        } else {
          const urls = {};
          const used = [...new Set(st.clips.map((c) => c.media))];
          for (let i = 0; i < used.length; i++) {
            setBusy(`Uploading clip ${i + 1} of ${used.length}…`);
            urls[used[i]] = await uploadMedia(st.media.find((m) => m.id === used[i]));
          }
          const edit = single ? { ...base, speed: c0.speed } : { ...base, clips: st.clips.map((c) => ({ url: urls[c.media], start: c.start, end: c.end, speed: c.speed })) };
          media = { media_type: 'video', media_url: urls[c0.media], video_edit: edit, ...(cover_url ? { cover_url } : {}) };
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

  const hasWork = st.clips.length || st.photos.length || st.text.trim() || st.question.trim();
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
              {busy && step === 'post' ? <ActivityIndicator color="#fff" size="small" /> : <Text style={s.primaryText}>{step === 'edit' ? 'Next' : st.laterAt ? 'Schedule' : 'Post'}</Text>}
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
                <Text style={s.dropTitle}>{st.format === 'video' ? 'Add clips' : 'Add photos'}</Text>
                <Text style={s.dropText}>{st.format === 'video' ? 'Several clips join into one video, up to 3 minutes.' : 'Up to 9, swiped or played as a slideshow.'}</Text>
                <View style={s.dropRow}>
                  <TouchableOpacity style={s.primary} onPress={browse}><Text style={s.primaryText}>Choose</Text></TouchableOpacity>
                  {st.format === 'video' ? (
                    <TouchableOpacity style={s.ghost} onPress={() => setCamera(true)}>
                      <Camera size={rs(16)} color={T.text} strokeWidth={2} /><Text style={s.ghostText}>Record</Text>
                    </TouchableOpacity>
                  ) : null}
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
          : <StudioEdit s={st} set={set} onAddClips={browse} onError={setError} />
      ) : (
        <StudioPost s={st} set={set} isSuper={isSuper} paid={paid} onPaid={setPaid} canPay={canPay} bestTimes={bestTimes} />
      )}

      <StudioCamera visible={camera} onClose={() => setCamera(false)} onDone={fromCamera} />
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
