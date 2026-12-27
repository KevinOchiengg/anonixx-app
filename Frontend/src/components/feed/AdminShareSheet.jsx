/** Super admin's Share sheet: the drop as an Anonixx-look video or photos for TikTok, X, Telegram and Clapper,
 * our own pages (videos go to Instagram as Reels), or the link. Web twins: SocialShare.tsx and PagesSheet.tsx. */
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Image, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Check, ChevronLeft, Clapperboard, Facebook, Instagram, Link2, Share2, Twitter, X } from 'lucide-react-native';
import { THEME } from '../../utils/theme';
import { timeAgo } from '../../utils/activity';
import { dropShareUrl, handCaption, myInviteCode } from '../../utils/shareLink';
import { apiFetch } from '../../screens/admin/adminShared';
import { TelegramLogo, TikTokLogo, XLogo } from './BrandLogos';
import WhatsAppIcon from './WhatsAppIcon';

const ICONS = { instagram: Instagram, facebook: Facebook, tiktok: Clapperboard, x: Twitter };
const TILES = { instagram: '#dd2a7b', facebook: '#1877F2', tiktok: '#000', x: '#000' };
const RUNNING = ['queued', 'processing'];
const ago = (iso) => {
  const t = timeAgo(iso);
  return t === 'now' ? 'just now' : /^\d+[mhd]$/.test(t) ? `${t} ago` : `on ${t}`;
};

const APPS = {
  tiktok: { name: 'TikTok', look: 'clean', tile: '#000', icon: <TikTokLogo size={25} /> },
  x: { name: 'X', look: 'clean', tile: '#000', icon: <XLogo size={22} /> },
  telegram: { name: 'Telegram', look: 'home', tile: '#26A5E4', icon: <TelegramLogo size={29} /> },
  clapper: { name: 'Clapper', look: 'clean', icon: <Clapperboard size={26} color={THEME.primary} /> },
};
const POLL_MS = 3000;
const GIVE_UP_MS = 10 * 60000;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** What's left to do inside the other app. */
function stepsFor(app, photo, copied) {
  const paste = copied ? 'Press and hold the caption box, then Paste.' : 'Add your caption.';
  if (app === 'telegram') return ['Pick your channel.', copied ? 'Check the caption is there. If not, paste it.' : 'Add your caption.', 'Send it.'];
  if (app === 'tiktok') return [photo ? 'Choose to post it, not Message.' : 'Tap Video, not Message.', 'Tap Next until you see the caption box.', paste, 'Tap Post.'];
  return [copied ? 'Check the caption is there. If not, paste it.' : 'Add your caption.', 'Tap Post.'];
}

function Tile({ label, tile, posted, onPress, children }) {
  return (
    <TouchableOpacity style={s.app} onPress={onPress} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={posted ? `${label}, posted` : label}>
      <View style={[s.appTile, tile && { backgroundColor: tile }]}>{children}</View>
      <Text style={s.appText} numberOfLines={1}>{label}</Text>
      {posted ? <View style={s.posted}><Check size={13} color={THEME.success} /><Text style={s.postedText}>Posted</Text></View> : null}
    </TouchableOpacity>
  );
}

function VideoPreview({ uri }) {
  const player = useVideoPlayer(uri, (p) => { p.loop = true; p.muted = true; p.play(); });
  return <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} />;
}

/** Makes the file, then hands it to the phone's share menu or the Telegram channel. */
function Prepare({ post, app, allPosted, onBack, onShared, onPosted }) {
  const { name, look } = APPS[app];
  const posted = allPosted[app];
  const photo = post.media_type === 'image';
  const what = photo ? 'photos' : 'video';
  const [made, setMade] = useState(null);
  const [files, setFiles] = useState(null);
  const [caption, setCaption] = useState(post.content || '');
  const [error, setError] = useState('');
  const [tries, setTries] = useState(0);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(null);
  const [finish, setFinish] = useState(null);
  const [marking, setMarking] = useState(false);
  const counted = useRef(false);
  const live = useRef(true);

  useEffect(() => {
    let on = true;
    live.current = true;
    (async () => {
      let message = `Couldn't make the ${what}. Try again.`;
      try {
        const until = Date.now() + GIVE_UP_MS;
        const path = `/publisher/drops/${post.id}/file`;
        const first = await apiFetch(path, { method: 'POST', body: { look } });
        if (!first.ok) {
          if (first.status < 500 && typeof first.data?.detail === 'string') message = first.data.detail;
          throw new Error();
        }
        let f = first.data;
        if (on) setCaption((c) => (c === (post.content || '') ? f.caption : c));
        let misses = 0;
        while (on && f.status === 'making' && Date.now() < until) {
          await wait(POLL_MS);
          if (!on) return;
          const r = await apiFetch(`${path}?look=${look}`).catch(() => null);
          if (r?.ok) { f = r.data; misses = 0; } else if (++misses > 5) throw new Error();
        }
        if (!on) return;
        if (f.status !== 'ready') throw new Error();
        const saved = [];
        for (const [i, url] of f.urls.entries()) {
          const dest = new File(Paths.cache, `anonixx-${post.id}-${look}-${i}.${f.kind === 'video' ? 'mp4' : 'jpg'}`);
          if (dest.exists) dest.delete();
          saved.push((await File.downloadFileAsync(url, dest)).uri);
        }
        if (!on) return;
        setMade(f);
        setFiles(saved);
      } catch {
        if (on) setError(message);
      }
    })();
    return () => { on = false; live.current = false; };
  }, [post.id, post.content, look, what, tries]);

  const toChannel = app === 'telegram' && !!made?.telegram;

  const postToChannel = async () => {
    setSending(true);
    setError('');
    try {
      const { ok, data } = await apiFetch(`/publisher/drops/${post.id}`, { method: 'POST', body: { platforms: ['telegram'], caption } });
      if (!ok) throw new Error(typeof data?.detail === 'string' ? data.detail : '');
      let job = data.job;
      while (live.current && RUNNING.includes(job.status)) {
        await wait(POLL_MS);
        const r = await apiFetch(`/publisher/jobs/${job.id}`).catch(() => null);
        if (r?.ok) job = r.data.job;
      }
      if (!live.current) return;
      const r = job.platforms.telegram;
      if (r?.status === 'posted') { onShared(); onPosted({ ...allPosted, telegram: { at: new Date().toISOString(), by_hand: false } }); setDone({ title: "It's live.", text: `Your channel has the ${what} and the link.`, url: r.url }); }
      else if (r?.status === 'unconfirmed') setDone({ title: 'Check your channel.', text: 'It may be live. Look before you post it again.' });
      else throw new Error(r?.error || job.error || '');
    } catch (e) {
      if (live.current) setError(e.message || "Couldn't post. Try again.");
    } finally {
      if (live.current) setSending(false);
    }
  };

  const mark = async (on) => {
    setMarking(true);
    setError('');
    try {
      const { ok, data } = await apiFetch(`/publisher/drops/${post.id}/posted`, { method: 'POST', body: { app, posted: on } });
      if (!ok) throw new Error();
      onPosted(data.posted);
      if (on) onBack();
    } catch {
      if (live.current) setError("Couldn't save that. Try again.");
    } finally {
      if (live.current) setMarking(false);
    }
  };

  const send = async () => {
    if (toChannel) { postToChannel(); return; }
    setError('');
    const text = app === 'x' ? handCaption(caption, made.x_link, 280) : handCaption(caption, 'anonixx.com');
    const copied = await Clipboard.setStringAsync(text).then(() => true, () => false);
    try {
      // The share menu takes one file at a time.
      for (const uri of files) await Sharing.shareAsync(uri, { mimeType: photo ? 'image/jpeg' : 'video/mp4', dialogTitle: `Share to ${name}` });
      if (!counted.current) onShared();
      counted.current = true;
      setFinish({ copied });
    } catch {
      setError(`Couldn't open ${name}. Try again.`);
    }
  };

  if (done) {
    return (
      <View style={s.done}>
        <View style={s.doneTile}><Check size={36} color={THEME.primary} /></View>
        <Text style={s.doneTitle}>{done.title}</Text>
        <Text style={s.doneText}>{done.text}</Text>
        {done.url ? (
          <TouchableOpacity style={[s.btn, s.ghost, s.wide]} onPress={() => Linking.openURL(done.url)}><Text style={s.btnText}>View post</Text></TouchableOpacity>
        ) : null}
        <TouchableOpacity style={[s.btn, s.wide]} onPress={onBack}><Text style={s.btnText}>Share somewhere else</Text></TouchableOpacity>
      </View>
    );
  }

  if (finish) {
    return (
      <View style={s.finish}>
        <View style={[s.appTile, APPS[app].tile && { backgroundColor: APPS[app].tile }]}>{APPS[app].icon}</View>
        <Text style={s.finishTitle}>Finish in {name}</Text>
        <Text style={s.finishNote}>It isn't posted yet.</Text>
        <View style={s.steps}>
          {stepsFor(app, photo, finish.copied).map((step, i) => (
            <View key={step} style={s.step}>
              <View style={s.stepNo}><Text style={s.stepNoText}>{i + 1}</Text></View>
              <Text style={s.stepText}>{step}</Text>
            </View>
          ))}
        </View>
        {error ? <Text style={s.err}>{error}</Text> : null}
        <TouchableOpacity style={[s.btn, s.wide, marking && { opacity: 0.45 }]} disabled={marking} onPress={() => mark(true)}>
          <Text style={s.btnText}>{marking ? 'Saving…' : 'I posted it'}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[s.btn, s.ghost, s.wide]} onPress={send}><Text style={s.btnText}>Open {name} again</Text></TouchableOpacity>
      </View>
    );
  }

  const ready = !!files;
  const retry = !!error && !ready;
  return (
    <View>
      <View style={s.prepHead}>
        <TouchableOpacity style={s.back} onPress={onBack} accessibilityRole="button" accessibilityLabel="Back"><ChevronLeft size={26} color={THEME.text} /></TouchableOpacity>
        <Text style={s.prepTitle}>{toChannel ? 'Post to Telegram' : `Share to ${name}`}</Text>
      </View>
      {posted ? (
        <View style={s.already}>
          <Check size={14} color={THEME.success} /><Text style={s.alreadyText}>Posted {ago(posted.at)}</Text>
          {posted.by_hand ? (
            <TouchableOpacity onPress={() => mark(false)} disabled={marking} hitSlop={12} accessibilityRole="button">
              <Text style={s.undo}>Not posted?</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
      <View style={s.prep}>
        <View style={s.look}>
          {ready ? (photo ? <Image source={{ uri: files[0] }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : <VideoPreview uri={files[0]} />)
            : error ? null : <ActivityIndicator color={THEME.textSecondary} />}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.label}>Caption</Text>
          <TextInput style={[s.input, s.prepInput]} value={caption} onChangeText={setCaption} multiline maxLength={1900} editable={!sending} accessibilityLabel="Caption" />
        </View>
      </View>
      {error ? <Text style={s.err}>{error}</Text> : null}
      <TouchableOpacity style={[s.btn, s.wide, { marginTop: 18 }, !retry && (!ready || sending) && { opacity: 0.45 }]} disabled={!retry && (!ready || sending)}
        onPress={retry ? () => { setError(''); setTries((n) => n + 1); } : send}>
        <Text style={s.btnText}>
          {retry ? 'Try again' : !ready ? `Making your ${what}…` : sending ? 'Posting…' : toChannel ? 'Post to our channel' : `Open ${name}`}
        </Text>
      </TouchableOpacity>
      <Text style={s.prepNote}>
        {error ? '' : !ready ? 'The first time can take a few minutes.' : toChannel ? 'Goes straight to the channel.' : `This copies the caption. Pick ${name} in the next menu.`}
      </Text>
    </View>
  );
}

function Pages({ dropId, onClose }) {
  const [st, setSt] = useState(null);
  const [error, setError] = useState('');
  const [caption, setCaption] = useState('');
  const [picked, setPicked] = useState([]);
  const [job, setJob] = useState(null);
  const [sending, setSending] = useState(false);
  const timer = useRef(null);
  const live = useRef(true);

  const follow = (j) => {
    if (!live.current) return;
    setJob(j);
    if (!RUNNING.includes(j.status)) return;
    timer.current = setTimeout(() => {
      apiFetch(`/publisher/jobs/${j.id}`).then(({ ok, data }) => follow(ok ? data.job : j)).catch(() => follow(j));
    }, 4000);
  };

  useEffect(() => {
    live.current = true;
    apiFetch(`/publisher/drops/${dropId}`).then(({ ok, data }) => {
      if (!ok) { setError(data?.detail || "Couldn't load. Try again."); return; }
      setSt(data);
      setCaption(data.caption);
      setPicked(data.pages.filter((p) => p.ready && !p.last && (p.id === 'instagram' || p.id === 'facebook')
        && (p.id !== 'instagram' || data.instagram_left !== 0)).map((p) => p.id));
      if (data.job) follow(data.job);
    }).catch(() => setError("Couldn't load. Try again."));
    return () => { live.current = false; clearTimeout(timer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dropId]);

  const post = async () => {
    setSending(true);
    setError('');
    try {
      const { ok, data } = await apiFetch(`/publisher/drops/${dropId}`, { method: 'POST', body: { platforms: picked, caption } });
      if (!ok) throw new Error(typeof data?.detail === 'string' ? data.detail : "Couldn't post. Try again.");
      follow(data.job);
    } catch (e) {
      setError(e.message);
    } finally {
      setSending(false);
    }
  };

  if (!st) {
    return error ? <Text style={s.err}>{error}</Text> : <ActivityIndicator color={THEME.primary} style={{ marginVertical: 32 }} />;
  }
  if (st.blocked) {
    return (
      <View style={{ marginVertical: 8 }}>
        <Text style={s.noteTitle}>Can't post this one</Text>
        <Text style={s.note}>{st.blocked}</Text>
      </View>
    );
  }

  const running = !!job && RUNNING.includes(job.status);
  const done = !!job && !running;
  const failed = done ? job.only.filter((id) => !['posted', 'skipped', 'unconfirmed'].includes(job.platforms[id]?.status)) : [];
  const why = done ? failed.map((id) => job.platforms[id]?.error).find(Boolean) || job.error : null;
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const label = (id) => st.pages.find((p) => p.id === id)?.label;

  const state = (p) => {
    if (job?.only.includes(p.id)) {
      const r = job.platforms[p.id];
      if (running) return <Text style={s.state}>Posting…</Text>;
      if (r?.status === 'posted') {
        return (
          <View style={s.stateRow}>
            <Check size={14} color={THEME.success} /><Text style={[s.state, { color: THEME.success }]}>Live</Text>
            {r.url ? <Text style={s.view} onPress={() => Linking.openURL(r.url)}>View</Text> : null}
          </View>
        );
      }
      if (r?.status === 'skipped') return <Text style={s.state}>Skipped</Text>;
      if (r?.status === 'unconfirmed') return <Text style={s.state}>May be live. Check the page</Text>;
      return <Text style={[s.state, { color: THEME.danger }]}>Didn't post</Text>;
    }
    if (!p.ready) return <Text style={s.state}>Not connected</Text>;
    if (p.id === 'instagram' && st.instagram_left === 0) return <Text style={s.state}>No posts left today</Text>;
    if (p.last?.unconfirmed) return <Text style={s.state}>May be live. Check the page</Text>;
    if (p.last) {
      return (
        <View style={s.stateRow}>
          <Text style={s.state}>Posted {ago(p.last.at)}</Text>
          {p.last.url ? <Text style={s.view} onPress={() => Linking.openURL(p.last.url)}>View</Text> : null}
        </View>
      );
    }
    return null;
  };

  return (
    <View>
      <View style={s.top}>
        <View style={s.preview}>
          {st.preview_url ? <Image source={{ uri: st.preview_url }} style={StyleSheet.absoluteFill} resizeMode="cover" />
            : <Text style={s.noImg}>The drop as a card</Text>}
          <Text style={s.kind}>{st.media === 'video' || st.media === 'voice' ? 'Reel' : 'Post'}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.label}>Caption</Text>
          <TextInput style={s.input} value={caption} onChangeText={setCaption} multiline maxLength={2000}
            editable={!job} placeholderTextColor={THEME.textMuted} />
        </View>
      </View>

      {st.pages.filter((p) => p.ready || p.id === 'instagram' || p.id === 'facebook').map((p) => {
        const off = !p.ready || (p.id === 'instagram' && st.instagram_left === 0) || !!job;
        const on = picked.includes(p.id);
        const Icon = ICONS[p.id];
        return (
          <TouchableOpacity key={p.id} style={s.page} disabled={off} onPress={() => toggle(p.id)} activeOpacity={0.7}
            accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: off }} accessibilityLabel={p.label}>
            <View style={[s.tile, { backgroundColor: TILES[p.id], opacity: p.ready ? 1 : 0.5 }]}><Icon size={18} color="#fff" /></View>
            <View style={{ flex: 1 }}>
              <Text style={s.rowText}>{p.label}</Text>
              {state(p)}
            </View>
            {!job ? <View style={[s.box, on && s.boxOn, off && { opacity: 0.4 }]}>{on ? <Check size={14} color="#fff" /> : null}</View> : null}
          </TouchableOpacity>
        );
      })}

      {st.instagram_left != null && st.instagram_left <= 10 && !done ? <Text style={s.hint}>{st.instagram_left} Instagram posts left today.</Text> : null}
      {why ? <Text style={s.err}>{why}</Text> : null}
      {error ? <Text style={s.err}>{error}</Text> : null}

      {done ? (
        <View style={s.actions}>
          {failed.length ? (
            <TouchableOpacity style={[s.btn, s.ghost]} onPress={() => { setPicked(failed); setJob(null); }}>
              <Text style={s.btnText}>Try again</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity style={s.btn} onPress={onClose}><Text style={s.btnText}>Done</Text></TouchableOpacity>
        </View>
      ) : (
        <TouchableOpacity style={[s.btn, s.go, (!picked.length || sending || running) && { opacity: 0.45 }]}
          disabled={!picked.length || sending || running} onPress={post}>
          {running || sending ? <ActivityIndicator color="#fff" /> : (
            <Text style={s.btnText}>
              Post now{picked.length ? ` to ${picked.length === 1 ? label(picked[0]) : `${picked.length} pages`}` : ''}
            </Text>
          )}
        </TouchableOpacity>
      )}
    </View>
  );
}

export default function AdminShareSheet({ post, onClose, onShared, onShareLink, onCopied }) {
  const insets = useSafeAreaInsets();
  const [view, setView] = useState('menu');   // menu | pages | an app
  const [posted, setPosted] = useState({});
  const byHand = !!post && post.kind !== 'hookup';
  useEffect(() => { if (!post) setView('menu'); }, [post]);
  useEffect(() => {
    setPosted({});
    if (!byHand) return undefined;
    let on = true;
    apiFetch(`/publisher/drops/${post.id}/posted`).then(({ ok, data }) => { if (on && ok) setPosted(data.posted); }).catch(() => {});
    return () => { on = false; };
  }, [post?.id, byHand]);
  const back = () => (view === 'menu' ? onClose() : setView('menu'));

  const whatsapp = async () => {
    const link = dropShareUrl(post.id, 'whatsapp', await myInviteCode());
    onShared(post);
    onClose();
    Linking.openURL(`https://wa.me/?text=${encodeURIComponent(link)}`).catch(() => {});
  };
  const copy = async () => {
    try {
      await Clipboard.setStringAsync(dropShareUrl(post.id, 'copy', await myInviteCode()));
      onShared(post);
      onCopied();
    } catch {}
    onClose();
  };

  const menu = post ? (
    <>
      {byHand ? (
        <View style={s.group}>
          <Text style={s.groupTitle}>Post the {post.media_type === 'image' ? 'photos' : 'video'}</Text>
          <View style={s.grid}>
            {Object.entries(APPS).map(([id, a]) => <Tile key={id} label={a.name} tile={a.tile} posted={!!posted[id]} onPress={() => setView(id)}>{a.icon}</Tile>)}
            <Tile label="Our pages" tile="#dd2a7b" onPress={() => setView('pages')}><Instagram size={26} color="#fff" /></Tile>
          </View>
        </View>
      ) : null}
      <View style={byHand ? [s.group, s.divided] : s.group}>
        <Text style={s.groupTitle}>Send the link</Text>
        <View style={s.grid}>
          <Tile label="WhatsApp" tile="#25D366" onPress={whatsapp}><WhatsAppIcon size={27} color="#fff" /></Tile>
          <Tile label="Copy link" onPress={copy}><Link2 size={25} color={THEME.primary} /></Tile>
          <Tile label="More" onPress={() => { onClose(); setTimeout(() => onShareLink(post), 250); }}><Share2 size={24} color={THEME.primary} /></Tile>
        </View>
      </View>
    </>
  ) : null;

  return (
    <Modal visible={!!post} transparent animationType="slide" onRequestClose={back} statusBarTranslucent>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={s.backdrop} onPress={onClose}>
          <Pressable style={[s.sheet, { paddingBottom: 16 + insets.bottom }]} onPress={() => {}}>
            <View style={s.handle} />
            <TouchableOpacity style={s.close} onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
              <X size={20} color={THEME.textSecondary} strokeWidth={2} />
            </TouchableOpacity>
            {APPS[view] ? null : <Text style={s.title}>{view === 'pages' ? 'Post to our pages' : 'Share'}</Text>}
            <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 560 }}>
              {!post ? null : view === 'pages' ? <Pages dropId={post.id} onClose={onClose} />
                : APPS[view] ? <Prepare key={view} post={post} app={view} allPosted={posted} onBack={() => setView('menu')} onShared={() => onShared(post)} onPosted={setPosted} />
                  : menu}
            </ScrollView>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: {
    backgroundColor: THEME.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20,
    paddingHorizontal: 16, paddingTop: 8, borderWidth: 1, borderColor: THEME.border,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: THEME.borderStrong, marginBottom: 8 },
  close: {
    position: 'absolute', top: 8, right: 10, zIndex: 2, width: 36, height: 36, borderRadius: 18,
    alignItems: 'center', justifyContent: 'center', backgroundColor: THEME.surfaceAlt,
  },
  title: { color: THEME.text, fontSize: 18, fontFamily: 'DMSans-Bold', marginBottom: 12, marginTop: 4 },
  tile: {
    width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,99,74,0.12)',
  },
  group: { paddingTop: 4, paddingBottom: 18 },
  divided: { borderTopWidth: 1, borderTopColor: THEME.border, paddingTop: 18 },
  groupTitle: { color: THEME.textSecondary, fontSize: 14, fontFamily: 'DMSans-Bold', marginBottom: 14 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 20 },
  app: { width: '25%', alignItems: 'center', gap: 8 },
  appTile: {
    width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,99,74,0.14)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)',
  },
  appText: { color: THEME.text, fontSize: 13, fontFamily: 'DMSans-Medium' },
  posted: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: -5 },
  postedText: { color: THEME.success, fontSize: 12, fontFamily: 'DMSans-Bold' },
  already: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: -8, marginBottom: 12 },
  alreadyText: { color: THEME.success, fontSize: 14, fontFamily: 'DMSans-Bold' },
  undo: { color: THEME.textSecondary, fontSize: 14, marginLeft: 6, textDecorationLine: 'underline' },
  finish: { paddingTop: 8 },
  finishTitle: { color: THEME.text, fontSize: 24, fontFamily: 'DMSans-Bold', marginTop: 16 },
  finishNote: { color: THEME.textSecondary, fontSize: 16, marginTop: 4 },
  steps: { gap: 14, marginTop: 20, marginBottom: 14 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepNo: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,99,74,0.14)' },
  stepNoText: { color: THEME.primary, fontSize: 14, fontFamily: 'DMSans-Bold' },
  stepText: { flex: 1, color: THEME.text, fontSize: 16, lineHeight: 22 },
  prepHead: { flexDirection: 'row', alignItems: 'center', minHeight: 44, marginBottom: 14, paddingRight: 48 },
  back: { width: 44, height: 44, marginLeft: -12, alignItems: 'center', justifyContent: 'center' },
  prepTitle: { color: THEME.text, fontSize: 20, fontFamily: 'DMSans-Bold' },
  prep: { flexDirection: 'row', gap: 16 },
  look: {
    width: 126, height: 224, borderRadius: 14, overflow: 'hidden', alignItems: 'center', justifyContent: 'center',
    backgroundColor: THEME.surfaceAlt, borderWidth: 1, borderColor: THEME.border,
  },
  prepInput: { height: 197, maxHeight: 197, fontSize: 16 },
  prepNote: { color: THEME.textSecondary, fontSize: 14, minHeight: 20, marginTop: 10, textAlign: 'center' },
  wide: { flex: 0, alignSelf: 'stretch', marginTop: 10 },
  done: { alignItems: 'center', paddingTop: 20 },
  doneTile: {
    width: 72, height: 72, borderRadius: 24, marginBottom: 18, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,99,74,0.14)',
  },
  doneTitle: { color: THEME.text, fontSize: 30, fontFamily: 'Fraunces-SemiBoldItalic' },
  doneText: { color: THEME.textSecondary, fontSize: 16, marginTop: 8, marginBottom: 14, textAlign: 'center' },
  rowText: { color: THEME.text, fontSize: 16, fontFamily: 'DMSans-SemiBold' },
  top: { flexDirection: 'row', gap: 12, marginBottom: 8 },
  preview: {
    width: 96, aspectRatio: 4 / 5, borderRadius: 12, overflow: 'hidden', backgroundColor: THEME.surfaceAlt,
    borderWidth: 1, borderColor: THEME.border, alignItems: 'center', justifyContent: 'center',
  },
  noImg: { color: THEME.textSecondary, fontSize: 12, textAlign: 'center', padding: 6 },
  kind: {
    position: 'absolute', left: 6, bottom: 6, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden',
    backgroundColor: 'rgba(0,0,0,0.6)', color: '#fff', fontSize: 11, fontFamily: 'DMSans-Bold',
  },
  label: { color: THEME.text, fontSize: 14, fontFamily: 'DMSans-Bold', marginBottom: 6 },
  input: {
    color: THEME.text, fontSize: 15, minHeight: 88, maxHeight: 160, padding: 10, borderRadius: 12, textAlignVertical: 'top',
    backgroundColor: THEME.surfaceAlt, borderWidth: 1, borderColor: THEME.border,
  },
  hint: { color: THEME.textSecondary, fontSize: 12, marginTop: 6 },
  page: {
    flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 56, paddingVertical: 8,
    borderBottomWidth: 1, borderBottomColor: THEME.border,
  },
  state: { color: THEME.textSecondary, fontSize: 13, marginTop: 2 },
  stateRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 },
  view: { color: THEME.primary, fontSize: 13, fontFamily: 'DMSans-Bold', marginLeft: 6 },
  box: {
    width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: THEME.borderStrong,
    alignItems: 'center', justifyContent: 'center',
  },
  boxOn: { backgroundColor: THEME.primary, borderColor: THEME.primary },
  note: { color: THEME.textSecondary, fontSize: 15, lineHeight: 22 },
  noteTitle: { color: THEME.text, fontSize: 17, fontFamily: 'DMSans-Bold', marginBottom: 4 },
  err: { color: THEME.danger, fontSize: 14, marginTop: 8 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 16 },
  btn: { flex: 1, height: 48, borderRadius: 999, backgroundColor: THEME.primary, alignItems: 'center', justifyContent: 'center' },
  ghost: { backgroundColor: THEME.surfaceAlt, borderWidth: 1, borderColor: THEME.border },
  go: { marginTop: 16 },
  btnText: { color: '#fff', fontSize: 16, fontFamily: 'DMSans-Bold' },
});
