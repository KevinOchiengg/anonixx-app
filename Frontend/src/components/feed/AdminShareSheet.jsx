/** Super admin's Share sheet: post the drop to Anonixx's own pages now (videos go to Instagram as
 * Reels), share it as a file, or share the link. Web twin: Web/components/PagesSheet.tsx. */
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Image, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, Clapperboard, ExternalLink, Facebook, Film, ImageIcon, Instagram, Link2, TriangleAlert, Twitter, X } from 'lucide-react-native';
import { THEME } from '../../utils/theme';
import { timeAgo } from '../../utils/activity';
import { apiFetch } from '../../screens/admin/adminShared';

const ICONS = { instagram: Instagram, facebook: Facebook, tiktok: Clapperboard, x: Twitter };
const TILES = { instagram: '#dd2a7b', facebook: '#1877F2', tiktok: '#000', x: '#000' };
const RUNNING = ['queued', 'processing'];
const ago = (iso) => {
  const t = timeAgo(iso);
  return t === 'now' ? 'just now' : /^\d+[mhd]$/.test(t) ? `${t} ago` : `on ${t}`;
};

function Row({ icon, label, onPress }) {
  return (
    <TouchableOpacity style={s.row} onPress={onPress} activeOpacity={0.7} accessibilityRole="button">
      <View style={s.tile}>{icon}</View>
      <Text style={s.rowText}>{label}</Text>
    </TouchableOpacity>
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
  const failed = done ? job.only.filter((id) => !['posted', 'skipped'].includes(job.platforms[id]?.status)) : [];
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
      return <Text style={[s.state, { color: THEME.danger }]}>Didn't post</Text>;
    }
    if (!p.ready) return <Text style={s.state}>Not connected</Text>;
    if (p.id === 'instagram' && st.instagram_left === 0) return <Text style={s.state}>No posts left today</Text>;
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
          <Text style={s.hint}>Hashtags and the link are added for you.</Text>
        </View>
      </View>

      {st.warning ? (
        <View style={s.warn} accessibilityRole="text">
          <TriangleAlert size={18} color={THEME.warning} />
          <Text style={s.warnText}>{st.warning}</Text>
        </View>
      ) : null}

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

export default function AdminShareSheet({ post, onClose, onShareFile, onShareVoice, onShareLink }) {
  const insets = useSafeAreaInsets();
  const [pages, setPages] = useState(false);
  useEffect(() => { if (!post) setPages(false); }, [post]);
  const pick = (fn) => () => { onClose(); setTimeout(() => fn(post), 250); };
  const video = post?.media_type === 'video';

  return (
    <Modal visible={!!post} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={s.backdrop} onPress={onClose}>
        <Pressable style={[s.sheet, { paddingBottom: 16 + insets.bottom }]} onPress={() => {}}>
          <View style={s.handle} />
          <TouchableOpacity style={s.close} onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
            <X size={20} color={THEME.textSecondary} strokeWidth={2} />
          </TouchableOpacity>
          <Text style={s.title}>{pages ? 'Post to our pages' : 'Share'}</Text>
          <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 560 }}>
            {pages && post ? <Pages dropId={post.id} onClose={onClose} /> : (
              <>
                <Row icon={<Instagram size={20} color={THEME.primary} />} label="Post to our pages" onPress={() => setPages(true)} />
                {post?.social_share ? (
                  <Row icon={video ? <Film size={20} color={THEME.primary} /> : <ImageIcon size={20} color={THEME.primary} />}
                    label={video ? 'Share as video' : 'Share as photos'} onPress={pick(onShareFile)} />
                ) : null}
                {post?.media_type === 'voice' && post?.audio_url ? (
                  <Row icon={<Film size={20} color={THEME.primary} />} label="Share as video" onPress={pick(onShareVoice)} />
                ) : null}
                <Row icon={<Link2 size={20} color={THEME.primary} />} label="Share link" onPress={pick(onShareLink)} />
              </>
            )}
          </ScrollView>
        </Pressable>
      </Pressable>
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
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10 },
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
  warn: {
    flexDirection: 'row', gap: 8, alignItems: 'flex-start', marginTop: 14, padding: 12, borderRadius: 12,
    backgroundColor: THEME.warningDim, borderWidth: 1, borderColor: THEME.warningBorder,
  },
  warnText: { flex: 1, color: THEME.warning, fontSize: 14, lineHeight: 20 },
  err: { color: THEME.danger, fontSize: 14, marginTop: 8 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 16 },
  btn: { flex: 1, height: 48, borderRadius: 999, backgroundColor: THEME.primary, alignItems: 'center', justifyContent: 'center' },
  ghost: { backgroundColor: THEME.surfaceAlt, borderWidth: 1, borderColor: THEME.border },
  go: { marginTop: 16 },
  btnText: { color: '#fff', fontSize: 16, fontFamily: 'DMSans-Bold' },
});
