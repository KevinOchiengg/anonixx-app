/** Post Studio for admins: pick or record → edit → post, like TikTok. Same flow, tools and drafts as
 * the website's /admin/post (components/admin/studio). */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as VideoThumbnails from 'expo-video-thumbnails';
import {
  ArrowLeft, BarChart3, FileText, Images, Mic, Trash2, Video,
} from 'lucide-react-native';
import { useToast } from '../../../components/ui/Toast';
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
import StudioLeaveSheet from './StudioLeaveSheet';
import { deleteDraft, listDrafts, openDraft, saveDraft, startVideoUpload, uploadMedia } from './drafts';
import { MAX_PHOTOS, PAID_PREVIEW_SECONDS, authed, blank, clipLength, mediaOf, offerCta, uid } from './model';

const TILES = [['photo', 'Photos', Images], ['text', 'Text', FileText], ['voice', 'Audio', Mic], ['poll', 'Poll', BarChart3]];
const ICON = { video: Video, photo: Images, text: FileText, voice: Mic, poll: BarChart3 };
const UNDO_MS = 5000;

export default function StudioScreen({ navigation, route }) {
  const { showToast } = useToast();
  const [st, setSt] = useState(() => (route?.params?.ad ? { ...blank(), offer: { ...blank().offer, on: true } } : blank()));
  const set = useCallback((fn) => setSt(fn), []);
  const [step, setStep] = useState('pick');
  const [draftId, setDraftId] = useState(null);
  const [drafts, setDrafts] = useState([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [leaving, setLeaving] = useState(false);
  const clean = useRef(null);
  const allowLeave = useRef(false);
  const [isSuper, setIsSuper] = useState(false);
  const [canStream, setCanStream] = useState(false);
  const [paid, setPaid] = useState(0);
  const [bestTimes, setBestTimes] = useState([]);
  const [offerMeta, setOfferMeta] = useState(null);
  const [showIssues, setShowIssues] = useState(false);
  const [removed, setRemoved] = useState(null);
  const undoTimer = useRef(null);
  const early = useRef(new Map());
  const pendingDelete = useRef(null);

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

  useEffect(() => () => {
    clearTimeout(undoTimer.current);
    if (pendingDelete.current) deleteDraft(pendingDelete.current).catch(() => {});
  }, []);

  const total = clipLength(st.clip);

  const add = (items, format) => {
    if (!items.length) return;
    const kind = format === 'photo' ? 'image' : 'video';
    const room = kind === 'image' ? MAX_PHOTOS - (format === st.format ? st.photos.length : 0) : 1;
    if (kind === 'image' && items.length > room) setError('Only 9 photos fit. Extras were skipped.');
    const media = items.slice(0, Math.max(0, room)).map((a) => ({ id: uid(), kind, url: a.uri, duration: a.duration || 0, w: a.width || 0, h: a.height || 0, size: a.size || 0 }));
    if (!media.length) return;
    if (kind === 'video') {
      const v = media[0];
      early.current.set(v.id, startVideoUpload(v, canStream && (!v.size || v.size <= STREAM_DIRECT_MAX_BYTES)));
    }
    set((x) => ({
      ...x,
      media: kind === 'video' ? media : [...x.media, ...media],
      clip: kind === 'video' ? { media: media[0].id, start: 0, end: Math.min(media[0].duration || MAX_CLIP_SECONDS, MAX_CLIP_SECONDS) } : x.clip,
      layers: kind === 'video' ? [] : x.layers,
      photos: kind === 'image' ? [...x.photos, ...media.map((m) => m.id)] : x.photos,
      ...(x.audience ? {} : { audience: 'adult', mature: true, share: false }),
    }));
    setStep('edit');
  };

  const browse = async (format = st.format) => {
    setError('');
    const video = format === 'video';
    const r = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: video ? ['videos'] : ['images'],
      allowsMultipleSelection: !video,
      selectionLimit: video ? 1 : MAX_PHOTOS,
      quality: 0.85,
      videoMaxDuration: 600,
    });
    if (r.canceled) return;
    add(r.assets.map((a) => ({ uri: a.uri, duration: (a.duration || 0) / 1000, width: a.width, height: a.height, size: a.fileSize || 0 })), format);
  };

  const pickFormat = (f) => {
    if (f === 'voice') { navigation.navigate('DropsRecord', {}); return; }
    if (f !== st.format) setSt((x) => ({ ...blank(f), text: x.text, sound: x.sound }));
    setError('');
    if (f === 'video' || f === 'photo') browse(f);
    else setStep('post');
  };

  const commitDelete = () => {
    clearTimeout(undoTimer.current);
    if (pendingDelete.current) deleteDraft(pendingDelete.current).catch(() => {});
    pendingDelete.current = null;
    setRemoved(null);
  };
  const removeDraft = (d) => {
    commitDelete();
    pendingDelete.current = d.id;
    setRemoved(d);
    setDrafts((l) => l.filter((x) => x.id !== d.id));
    undoTimer.current = setTimeout(commitDelete, UNDO_MS);
  };
  const undoDelete = () => {
    clearTimeout(undoTimer.current);
    const d = removed;
    pendingDelete.current = null;
    setRemoved(null);
    if (d) setDrafts((l) => [d, ...l]);
  };

  const loadDraft = async (id) => {
    setBusy('Opening draft…');
    try {
      const d = await openDraft(id);
      setSt(d);
      clean.current = d;
      setDraftId(id);
      setStep(d.format === 'video' || d.format === 'photo' ? 'edit' : 'post');
    } catch (e) { setError(e.message); } finally { setBusy(''); }
  };

  const keep = async (quiet = false) => {
    setError('');
    try {
      const r = await saveDraft(st, draftId, setBusy);
      setDraftId(r.id);
      setSt(r.state);
      clean.current = r.state;
      if (!quiet) showToast({ type: 'success', title: 'Draft saved.' });
      return true;
    } catch (e) { setError(e.message); return false; } finally { setBusy(''); }
  };

  const opts = st.options.map((o) => o.trim()).filter(Boolean);
  const pollMode = st.pollMode || 'none';
  const pollPics = pollMode === 'none' ? [] : (st.pollPics || []).filter(Boolean).slice(0, pollMode === 'two' ? 2 : 1);
  const picNames = st.options.slice(0, 2).map((o) => o.trim());
  const blocker =
    st.format === 'video' ? (!st.clip ? 'Add a video.' : total < 1 ? 'The video must be at least a second long.' : total > MAX_CLIP_SECONDS + 0.5 ? 'Trim the video to 3 minutes or less.' : '')
    : st.format === 'photo' ? (st.photos.length ? '' : 'Add a photo.')
    : '';
  const pollIssue = st.format !== 'poll' ? null
    : !st.question.trim() ? { field: 'question', msg: 'Ask a question.' }
    : pollMode === 'two' && pollPics.length < 2 ? { field: 'pics', msg: 'Add both photos.' }
    : pollMode === 'one' && !pollPics.length ? { field: 'pics', msg: 'Add the photo.' }
    : pollMode !== 'none' && !picNames[0] ? { field: 'name0', msg: 'Name the left side so votes make sense.' }
    : pollMode !== 'none' && !picNames[1] ? { field: 'name1', msg: 'Name the right side so votes make sense.' }
    : opts.length < 2 ? { field: 'options', msg: 'Add at least two options.' }
    : null;
  const isOffer = isSuper && st.offer?.on && (st.format === 'video' || st.format === 'photo');
  const canPay = isSuper && canStream && st.format === 'video' && !isOffer;
  const offerBad = !isOffer ? ''
    : !st.offer.shop.trim() ? "Add the shop's name."
    : !/^https:\/\/[^\s/]+\.[^\s]+$/.test(st.offer.link.trim()) ? 'Paste the full https:// link from the affiliate program.'
    : !st.text.trim() ? 'Write a caption for the offer.'
    : '';
  const laterBad = st.laterAt && new Date(st.laterAt).getTime() < Date.now() + 60e3 ? 'Pick a time at least a minute from now.' : '';
  const needsAudience = (st.format === 'video' || st.format === 'photo') && !isOffer && !st.audience;
  const issue = blocker ? { field: 'media', msg: blocker }
    : needsAudience ? { field: 'audience', msg: 'Choose who this is for: safe for everyone, or 18+.' }
    : st.format === 'text' && !st.text.trim() ? { field: 'text', msg: 'Write something to post.' }
    : pollIssue
    || (offerBad ? { field: 'offer', msg: offerBad } : laterBad ? { field: 'later', msg: laterBad } : null);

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
        ad_type: 'affiliate', title: st.text.trim(), link_url: o.link.trim(), cta: offerCta(o), shop: o.shop.trim(),
        price: Number(o.price) > 0 ? Number(o.price) : null,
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

  const publish = async () => {
    if (issue) { setError(issue.msg); setShowIssues(true); return; }
    setError('');
    const at = st.laterAt || null;
    if (isOffer) {
      try {
        await publishOffer(at);
        if (draftId) deleteDraft(draftId).catch(() => {});
        showToast({ type: 'success', title: at ? 'Offer queued.' : 'Offer running.', message: 'It shows as Sponsored, after drops it fits.' });
        allowLeave.current = true;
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
        const pre = source.remote ? null : early.current.get(source.id);
        if (pre) setBusy('Finishing the upload…');
        const done = pre ? await pre.catch(() => null) : null;
        if (done?.streamUid) {
          stream = { uid: done.streamUid, start: clip.start, end: clip.end };
          media = { media_type: 'video', video_edit: edit, ...(cover_url ? { cover_url } : {}) };
        } else if (done?.url) {
          media = { media_type: 'video', media_url: done.url, video_edit: edit, ...(cover_url ? { cover_url } : {}) };
        } else if (canStream && !source.remote && (!source.size || source.size <= STREAM_DIRECT_MAX_BYTES)) {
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
        media = { poll: { question: st.question.trim(), options: opts.slice(0, pollPics.length ? 2 : 4), ...(pollPics.length ? { images: pollPics } : {}) } };
      }

      const body = {
        kind: 'confession',
        confession: st.text.trim() || (st.format === 'poll' ? st.question.trim() : undefined),
        font_style: 'classic',
        sensitivity: st.mature ? 'mature' : 'general',
        publisher_opt_in: st.share,
        ...(st.format === 'video' && st.guestPreview && !paid ? { guest_preview: true } : {}),
        ...(st.sensitive ? { sensitive: true } : {}),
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
      allowLeave.current = true;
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
    if (!hasWork || st === clean.current) { discard(); return; }
    setLeaving(true);
  };
  const discard = () => {
    setLeaving(false);
    clean.current = null;
    setSt(blank(st.format)); setDraftId(null); setStep('pick'); setShowIssues(false);
  };
  const saveAndLeave = async () => {
    const ok = await keep(true);
    setLeaving(false);
    if (ok) { discard(); showToast({ type: 'success', title: 'Saved to drafts.' }); }
  };

  // The phone's back button and swipe-back act like the Back arrow while a drop is being made.
  const backRef = useRef(back);
  backRef.current = back;
  const inFlow = step !== 'pick';
  useEffect(() => {
    if (!inFlow) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { backRef.current(); return true; });
    return () => sub.remove();
  }, [inFlow]);
  useEffect(() => navigation.addListener('beforeRemove', (e) => {
    if (allowLeave.current || !inFlow) return;
    e.preventDefault();
    backRef.current();
  }), [navigation, inFlow]);

  const next = () => {
    if (blocker) setError(blocker);
    else { setError(''); setStep('post'); }
  };
  const postLabel = st.laterAt ? 'Schedule' : isOffer ? 'Run offer' : 'Post';

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <View style={s.top}>
        <TouchableOpacity style={s.round} onPress={back} hitSlop={HIT_SLOP} accessibilityLabel="Back"><ArrowLeft size={rs(20)} color={T.text} strokeWidth={2} /></TouchableOpacity>
        {step === 'pick' ? (
          <View style={{ flex: 1 }}>
            <Text style={s.title}>Post a drop</Text>
            <Text style={s.sub}>Shows in the feed as Anonixx.</Text>
          </View>
        ) : (
          <View style={s.steps} accessibilityLabel={`Step ${step === 'edit' ? 1 : 2} of 2`}>
            <Text style={[s.stepText, step === 'edit' && s.stepOn]}>Make</Text>
            <View style={s.stepBar} />
            <Text style={[s.stepText, step === 'post' && s.stepOn]}>Post</Text>
          </View>
        )}
        {step !== 'pick' ? (
          <TouchableOpacity style={s.ghost} onPress={keep} disabled={!!busy}><Text style={s.ghostText}>Save draft</Text></TouchableOpacity>
        ) : null}
        {step === 'edit' ? (
          <TouchableOpacity style={[s.primary, !!busy && { opacity: 0.5 }]} onPress={next} disabled={!!busy}><Text style={s.primaryText}>Next</Text></TouchableOpacity>
        ) : null}
      </View>
      {error || busy ? <Text style={[s.msg, error && s.msgBad]}>{error || busy}</Text> : null}

      {step === 'pick' ? (
        <View style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={s.pick}>
            <TouchableOpacity style={s.hero} onPress={() => pickFormat('video')} accessibilityRole="button">
              <View style={s.heroIc}><Video size={rs(24)} color={T.background} strokeWidth={2} /></View>
              <View style={{ flex: 1 }}>
                <Text style={s.heroTitle}>Video</Text>
                <Text style={s.heroText}>Opens your gallery. Up to 3 minutes.</Text>
              </View>
            </TouchableOpacity>
            <View style={s.tiles}>
              {TILES.map(([id, label, Icon]) => (
                <TouchableOpacity key={id} style={s.tile} onPress={() => pickFormat(id)} accessibilityRole="button">
                  <Icon size={rs(22)} color={T.primary} strokeWidth={2} />
                  <Text style={s.tileText}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={s.label}>Drafts{drafts.length ? ` · ${drafts.length}` : ''}</Text>
            {drafts.length ? drafts.map((d) => {
              const Icon = ICON[d.format] || FileText;
              return (
                <View key={d.id} style={s.draft}>
                  <TouchableOpacity style={s.draftMain} onPress={() => loadDraft(d.id)}>
                    {d.thumb ? <Image source={{ uri: d.thumb }} style={s.draftThumb} /> : <View style={[s.draftThumb, s.draftIc]}><Icon size={rs(18)} color={T.primary} strokeWidth={2} /></View>}
                    <View style={{ flex: 1 }}>
                      <Text style={s.draftTitle} numberOfLines={1}>{d.title || 'Untitled'}</Text>
                      <Text style={s.sub}>{d.updated_at ? new Date(d.updated_at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''}</Text>
                    </View>
                  </TouchableOpacity>
                  <TouchableOpacity style={s.trash} hitSlop={HIT_SLOP} accessibilityLabel={`Delete draft ${d.title || 'Untitled'}`} onPress={() => removeDraft(d)}>
                    <Trash2 size={rs(18)} color={T.textSecondary} strokeWidth={2} />
                  </TouchableOpacity>
                </View>
              );
            }) : <Text style={s.sub}>No drafts. Save draft keeps one here.</Text>}
          </ScrollView>
          {removed ? (
            <View style={s.toast} accessibilityLiveRegion="polite">
              <Text style={s.toastText}>Draft deleted</Text>
              <TouchableOpacity onPress={undoDelete} hitSlop={HIT_SLOP}><Text style={s.toastUndo}>Undo</Text></TouchableOpacity>
            </View>
          ) : null}
        </View>
      ) : step === 'edit' ? (
        st.format === 'photo'
          ? <StudioPhotos s={st} set={set} onAdd={() => browse()} />
          : <StudioEdit s={st} set={set} onError={setError} />
      ) : (
        <View style={{ flex: 1 }}>
          <StudioPost s={st} set={set} isSuper={isSuper} offerMeta={offerMeta} paid={paid} onPaid={setPaid} canPay={canPay} bestTimes={bestTimes}
            issue={showIssues ? issue : null} />
          <View style={s.postBar}>
            <TouchableOpacity style={[s.postBtn, !!busy && { opacity: 0.6 }]} onPress={publish} disabled={!!busy} accessibilityRole="button">
              {busy ? <ActivityIndicator color={T.background} /> : <Text style={s.postText}>{postLabel}</Text>}
            </TouchableOpacity>
          </View>
        </View>
      )}

      <StudioLeaveSheet visible={leaving} saving={!!busy} onClose={() => setLeaving(false)} onDiscard={discard} onSave={saveAndLeave} />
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
  pick: { padding: SPACING.md, gap: SPACING.md, paddingBottom: rs(100) },
  sub: { color: T.textSecondary, fontSize: rf(12) },
  hero: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, padding: SPACING.md, borderRadius: RADIUS.xl, backgroundColor: T.primary },
  heroIc: { width: rs(48), height: rs(48), borderRadius: rs(14), alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(11,15,24,0.14)' },
  heroTitle: { color: T.background, fontSize: rf(17), fontFamily: 'DMSans-Bold' },
  heroText: { color: T.background, opacity: 0.8, fontSize: rf(13) },
  tiles: { flexDirection: 'row', gap: SPACING.sm },
  tile: { flex: 1, height: rs(84), alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: RADIUS.lg, backgroundColor: T.surface, borderWidth: 1, borderColor: T.border },
  tileText: { color: T.text, fontSize: rf(13), fontFamily: 'DMSans-SemiBold' },
  draftIc: { alignItems: 'center', justifyContent: 'center' },
  trash: { width: rs(44), height: rs(44), alignItems: 'center', justifyContent: 'center' },
  toast: { position: 'absolute', left: SPACING.md, right: SPACING.md, bottom: SPACING.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, borderRadius: RADIUS.lg, backgroundColor: T.text },
  toastText: { color: T.background, fontSize: rf(14), fontFamily: 'DMSans-SemiBold' },
  toastUndo: { color: '#c2361f', fontSize: rf(14), fontFamily: 'DMSans-Bold', padding: 4 },
  steps: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  stepText: { color: T.textSecondary, fontSize: rf(13), fontFamily: 'DMSans-Medium' },
  stepOn: { color: T.text, fontFamily: 'DMSans-Bold' },
  stepBar: { flex: 1, maxWidth: rs(80), height: 2, borderRadius: 2, backgroundColor: T.primary },
  postBar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: SPACING.md, paddingTop: SPACING.sm, paddingBottom: SPACING.lg, backgroundColor: T.background },
  postBtn: { height: rs(54), borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: T.primary },
  postText: { color: T.background, fontSize: rf(17), fontFamily: 'DMSans-Bold' },
  label: { color: T.text, fontSize: rf(14), fontFamily: 'DMSans-Bold' },
  draft: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, padding: SPACING.sm, borderRadius: RADIUS.md, backgroundColor: T.surface, borderWidth: 1, borderColor: T.border },
  draftMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  draftThumb: { width: rs(40), height: rs(52), borderRadius: 8, backgroundColor: T.surfaceAlt },
  draftTitle: { color: T.text, fontSize: rf(14), fontFamily: 'DMSans-Bold' },
});
