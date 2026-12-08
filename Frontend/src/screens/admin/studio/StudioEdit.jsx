/** Edit step: preview with draggable text and stickers, tools, and a timeline of clips and layers.
 * Same tools as the website's components/admin/studio/EditStep.tsx; here the edit plays live
 * (the app can't build a new file). */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Image, PanResponder, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Slider from '@react-native-community/slider';
import { VideoView, useVideoPlayer } from 'expo-video';
import * as VideoThumbnails from 'expo-video-thumbnails';
import {
  useAudioPlayer, useAudioRecorder, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync,
} from 'expo-audio';
import {
  Captions, ChevronLeft, ChevronRight, Copy, Gauge, Mic, Music, Pause, Play, Plus, Scissors, Smile, Square, Trash2, Type, Wand2,
} from 'lucide-react-native';
import { Overlay } from '../../../components/common/VideoOverlays';
import { FILTERS, SPEEDS, clipLength, filterTint, fmtTime, locate, showsAt, MAX_CLIP_SECONDS } from '../../../utils/videoEdit';
import { rf, rs, SPACING, RADIUS, HIT_SLOP } from '../../../utils/responsive';
import T from '../../../utils/theme';
import SoundPanel from './SoundPanel';
import { uploadMedia } from './drafts';
import { STICKERS, WORD_STICKERS, authed, totalLength, uid } from './model';

const TOOLS = [
  ['text', 'Text', Type], ['stickers', 'Stickers', Smile], ['looks', 'Looks', Wand2], ['speed', 'Speed', Gauge],
  ['sound', 'Sound', Music], ['voice', 'Voice', Mic], ['captions', 'Captions', Captions],
];
const SIZES = [['s', 'S'], ['m', 'M'], ['l', 'L']];
const STYLES = [['shadow', 'Plain'], ['dark', 'Dark'], ['coral', 'Coral'], ['light', 'Light']];

const Chip = ({ label, on, onPress, icon }) => (
  <TouchableOpacity style={[s.chip, on && s.chipOn]} onPress={onPress} hitSlop={HIT_SLOP}>
    {icon}
    <Text style={[s.chipText, on && s.chipTextOn]}>{label}</Text>
  </TouchableOpacity>
);

const Seg = ({ items, value, onChange }) => (
  <View style={s.seg}>
    {items.map(([k, l]) => (
      <TouchableOpacity key={String(k)} style={[s.segBtn, value === k && s.segOn]} onPress={() => onChange(k)}>
        <Text style={[s.segText, value === k && s.segTextOn]}>{l}</Text>
      </TouchableOpacity>
    ))}
  </View>
);

const Range = ({ label, min, max, step, value, onChange }) => (
  <View>
    <Text style={s.label}>{label}</Text>
    <Slider minimumValue={min} maximumValue={max} step={step} value={value} onValueChange={onChange}
      minimumTrackTintColor={T.primary} maximumTrackTintColor={T.borderStrong} thumbTintColor={T.primary} />
  </View>
);

// A layer on the preview: drag to move, tap to select.
function Layer({ l, box, selected, onSelect, onMove }) {
  const start = useRef({ x: l.x, y: l.y });
  const latest = useRef(l);
  latest.current = l;
  const boxRef = useRef(box);
  boxRef.current = box;
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: () => { start.current = { x: latest.current.x, y: latest.current.y }; onSelect(latest.current.id); },
    onPanResponderMove: (_, g) => onMove(latest.current.id, {
      x: Math.min(0.97, Math.max(0.03, start.current.x + g.dx / boxRef.current.width)),
      y: Math.min(0.97, Math.max(0.03, start.current.y + g.dy / boxRef.current.height)),
    }),
  })).current;
  const w = box.width * 0.86;
  return (
    <View {...pan.panHandlers} style={{ position: 'absolute', left: l.x * box.width - w / 2, top: l.y * box.height - 40, width: w, height: 80 }}>
      <Overlay o={{ ...l, x: 0.5, y: 0.5, text: l.text || 'Type here' }} width={w} height={80} selected={selected} />
    </View>
  );
}

export default function StudioEdit({ s: st, set, onAddClips, onError }) {
  const total = totalLength(st.clips);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [ci, setCi] = useState(0);
  const [tool, setTool] = useState(null);
  const [sel, setSel] = useState(null);
  const [clipSel, setClipSel] = useState(st.clips[0]?.id ?? null);
  const [box, setBox] = useState(null);
  const [tlW, setTlW] = useState(1);
  const [thumbs, setThumbs] = useState({});
  const [sounds, setSounds] = useState([]);
  const [recording, setRecording] = useState(false);
  const [captioning, setCaptioning] = useState(false);
  const ciRef = useRef(0);
  ciRef.current = ci;
  const tRef = useRef(0);
  const player = useVideoPlayer(null, (p) => { p.loop = false; p.timeUpdateEventInterval = 0.1; });
  const voicePlayer = useAudioPlayer(null);
  const soundPlayer = useAudioPlayer(null);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const loadedVoice = useRef('');
  const loadedSound = useRef('');

  const clip = st.clips[Math.min(ci, st.clips.length - 1)];
  const mediaOf = (c) => st.media.find((m) => m.id === c?.media);
  const layer = st.layers.find((l) => l.id === sel) || null;
  const selClip = st.clips.find((c) => c.id === clipSel) || null;
  const soundUrl = sounds.find((x) => x.id === st.sound?.id)?.url;
  const tint = filterTint(st.filter);

  useEffect(() => {
    authed('/sounds').then((d) => setSounds(d.sounds || [])).catch(() => {});
  }, []);

  const loadClip = useCallback((i, at, play) => {
    const c = st.clips[i];
    const m = mediaOf(c);
    if (!c || !m) return;
    ciRef.current = i;
    setCi(i);
    player.replaceAsync({ uri: m.url }).then(() => {
      player.currentTime = at ?? c.start;
      player.playbackRate = c.speed || 1;
      player.volume = recording ? 0 : st.volume;
      if (play) player.play();
    }).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.clips, st.media, player, st.volume, recording]);

  useEffect(() => { if (st.clips.length) loadClip(0, undefined, false); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const seek = useCallback((out, play = playing) => {
    const at = Math.min(Math.max(0, out), Math.max(0, total - 0.05));
    const loc = locate(st.clips, at);
    tRef.current = at;
    setT(at);
    if (loc.i === ciRef.current) player.currentTime = loc.fileT;
    else loadClip(loc.i, loc.fileT, play);
  }, [st.clips, total, player, loadClip, playing]);

  useEffect(() => {
    if (ci >= st.clips.length && st.clips.length) loadClip(st.clips.length - 1, undefined, false);
    if (tRef.current > total) seek(0, false);
    const c = st.clips[ciRef.current];
    if (c) player.playbackRate = c.speed || 1;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.clips]);

  useEffect(() => { player.volume = recording ? 0 : st.volume; }, [player, st.volume, recording]);

  // Thumbnails for the clip strip.
  useEffect(() => {
    st.clips.forEach((c) => {
      const key = `${c.id}:${Math.round(c.start)}`;
      const m = mediaOf(c);
      if (thumbs[key] || !m) return;
      VideoThumbnails.getThumbnailAsync(m.url, { time: Math.round(c.start * 1000), quality: 0.3 })
        .then(({ uri }) => setThumbs((x) => ({ ...x, [key]: uri })))
        .catch(() => {});
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.clips]);

  // The playhead and the audio tracks follow the video while it plays.
  useEffect(() => {
    if (!playing) {
      player.pause();
      voicePlayer.pause();
      soundPlayer.pause();
      return undefined;
    }
    player.play();
    const id = setInterval(() => {
      const c = st.clips[ciRef.current];
      if (!c) return;
      const ct = player.currentTime || 0;
      const before = st.clips.slice(0, ciRef.current).reduce((n, x) => n + clipLength(x), 0);
      const out = before + Math.max(0, ct - c.start) / (c.speed || 1);
      tRef.current = out;
      setT(out);
      if (ct >= c.end - 0.05) {
        if (ciRef.current + 1 < st.clips.length) loadClip(ciRef.current + 1, undefined, true);
        else if (recording) stopVoice();
        else seek(0, true);
        return;
      }
      follow(voicePlayer, st.voice && !recording ? st.voice.url : '', loadedVoice, out, st.voice?.volume ?? 1);
      follow(soundPlayer, soundUrl && !recording ? soundUrl : '', loadedSound, out + (st.sound?.start ?? 0), st.sound?.volume ?? 1);
    }, 100);
    return () => clearInterval(id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, st.clips, st.voice, soundUrl, st.sound, recording]);

  function follow(p, url, loaded, want, volume) {
    if (!url) { if (p.playing) p.pause(); return; }
    if (loaded.current !== url) { loaded.current = url; p.replace({ uri: url }); }
    p.volume = volume;
    const len = p.duration || Infinity;
    if (want >= len) { if (p.playing) p.pause(); return; }
    if (Math.abs((p.currentTime || 0) - want) > 0.4) p.seekTo(want);
    if (!p.playing) p.play();
  }

  const update = (id, patch) => set((x) => ({ ...x, layers: x.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));
  const updateClip = (id, patch) => set((x) => ({ ...x, clips: x.clips.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));
  const plainCount = st.layers.filter((l) => l.kind !== 'caption').length;

  const addLayer = (l) => {
    if (l.kind !== 'caption' && plainCount >= 10) { onError('Up to 10 texts and stickers fit on one video.'); return; }
    const id = uid();
    set((x) => ({ ...x, layers: [...x.layers, { ...l, id }] }));
    setSel(id);
    setTool(null);
  };

  const split = () => {
    const loc = locate(st.clips, t);
    const c = st.clips[loc.i];
    if (!c || loc.fileT - c.start < 0.3 || c.end - loc.fileT < 0.3) { onError('Move the playhead inside a clip to split it.'); return; }
    const b = { ...c, id: uid(), start: loc.fileT };
    set((x) => ({ ...x, clips: x.clips.flatMap((y) => (y.id === c.id ? [{ ...y, end: loc.fileT }, b] : [y])) }));
    setClipSel(b.id);
  };

  const moveClip = (id, dir) => set((x) => {
    const i = x.clips.findIndex((c) => c.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= x.clips.length) return x;
    const clips = [...x.clips];
    [clips[i], clips[j]] = [clips[j], clips[i]];
    return { ...x, clips };
  });

  const removeClip = (id) => {
    if (st.clips.length === 1) { onError('A video needs at least one clip.'); return; }
    set((x) => ({ ...x, clips: x.clips.filter((c) => c.id !== id) }));
    setClipSel(null);
  };

  async function startVoice() {
    try {
      const { granted } = await requestRecordingPermissionsAsync();
      if (!granted) { onError('Allow the microphone to record a voiceover.'); return; }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      seek(0, false);
      recorder.record();
      setRecording(true);
      setPlaying(true);
    } catch {
      onError("Couldn't start recording.");
    }
  }

  async function stopVoice() {
    setPlaying(false);
    setRecording(false);
    try {
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      if (recorder.uri) set((x) => ({ ...x, voice: { url: recorder.uri, volume: 1, seconds: tRef.current } }));
    } catch { /* nothing recorded */ }
  }

  // Each clip goes up once, then its speech comes back as timed lines on the edited timeline.
  async function autoCaptions() {
    setCaptioning(true);
    setPlaying(false);
    try {
      const media = [...st.media];
      const lines = [];
      let before = 0;
      for (const c of st.clips) {
        const i = media.findIndex((m) => m.id === c.media);
        if (!media[i].remote) media[i] = { ...media[i], remote: await uploadMedia(media[i]) };
        const form = new FormData();
        form.append('url', media[i].remote);
        const r = await authed('/admin/studio/captions', { form });
        (r.lines || []).forEach((ln) => {
          if (ln.until <= c.start || ln.at >= c.end) return;
          const sp = c.speed || 1;
          lines.push({ text: ln.text, at: before + (Math.max(ln.at, c.start) - c.start) / sp, until: before + (Math.min(ln.until, c.end) - c.start) / sp });
        });
        before += clipLength(c);
      }
      if (!lines.length) { onError('No speech found to caption.'); return; }
      set((x) => ({
        ...x,
        media,
        layers: [
          ...x.layers.filter((l) => l.kind !== 'caption'),
          ...lines.slice(0, 150).map((ln) => ({ id: uid(), text: ln.text.slice(0, 80), at: ln.at, until: ln.until, x: 0.5, y: 0.74, size: 'm', style: 'shadow', kind: 'caption' })),
        ],
      }));
    } catch (e) {
      onError(e.message);
    } finally {
      setCaptioning(false);
    }
  }

  const captions = st.layers.filter((l) => l.kind === 'caption');
  const plain = st.layers.filter((l) => l.kind !== 'caption');
  const visible = st.layers.filter((l) => showsAt(l, t));
  const over = total > MAX_CLIP_SECONDS + 0.5;
  const pct = (v) => `${total ? Math.min(100, Math.max(0, (v / total) * 100)) : 0}%`;

  const panel = layer ? (
    <View style={s.block}>
      <TextInput style={s.input} value={layer.text} onChangeText={(v) => update(layer.id, { text: v })} maxLength={80} multiline autoFocus
        placeholder={layer.kind === 'sticker' ? 'Sticker' : 'Type here'} placeholderTextColor={T.textMuted} />
      <View style={s.wrapRow}>
        <Seg items={SIZES} value={layer.size} onChange={(v) => update(layer.id, { size: v })} />
        <Seg items={STYLES} value={layer.style} onChange={(v) => update(layer.id, { style: v })} />
      </View>
      {layer.kind !== 'caption' ? (
        <>
          <Range label={`Turn ${Math.round(layer.rot || 0)}°`} min={-45} max={45} step={1} value={layer.rot || 0} onChange={(v) => update(layer.id, { rot: v })} />
          <Range label={`Size ${Math.round((layer.scale || 1) * 100)}%`} min={0.5} max={2.5} step={0.05} value={layer.scale || 1} onChange={(v) => update(layer.id, { scale: v })} />
        </>
      ) : null}
      <Text style={s.label}>{layer.at == null && layer.until == null ? 'Whole video' : `${fmtTime(layer.at ?? 0)} – ${fmtTime(layer.until ?? total)}`}</Text>
      <View style={s.wrapRow}>
        <Chip label="Starts here" onPress={() => update(layer.id, { at: Math.min(t, (layer.until ?? total) - 0.3) })} />
        <Chip label="Ends here" onPress={() => update(layer.id, { until: Math.max(t, (layer.at ?? 0) + 0.3) })} />
        {layer.at != null || layer.until != null ? <Chip label="Whole video" onPress={() => update(layer.id, { at: undefined, until: undefined })} /> : null}
        {layer.kind !== 'caption' ? <Chip label="Copy" icon={<Copy size={rs(14)} color={T.text} strokeWidth={2} />} onPress={() => addLayer({ ...layer, x: Math.min(0.9, layer.x + 0.05), y: Math.min(0.9, layer.y + 0.05) })} /> : null}
        <Chip label="Delete" icon={<Trash2 size={rs(14)} color={T.text} strokeWidth={2} />} onPress={() => { set((x) => ({ ...x, layers: x.layers.filter((l) => l.id !== layer.id) })); setSel(null); }} />
      </View>
    </View>
  ) : tool === 'stickers' ? (
    <View style={s.stickers}>
      {STICKERS.map((e) => (
        <TouchableOpacity key={e} style={s.sticker} onPress={() => addLayer({ text: e, x: 0.5, y: 0.3, size: 'm', style: 'shadow', kind: 'sticker' })} accessibilityLabel={`Sticker ${e}`}>
          <Text style={s.stickerText}>{e}</Text>
        </TouchableOpacity>
      ))}
      {WORD_STICKERS.map((w) => (
        <TouchableOpacity key={w} style={[s.sticker, s.word]} onPress={() => addLayer({ text: w, x: 0.5, y: 0.3, size: 'm', style: 'coral', kind: 'sticker', rot: -6 })}>
          <Text style={s.wordText}>{w}</Text>
        </TouchableOpacity>
      ))}
    </View>
  ) : tool === 'looks' ? (
    <View style={s.wrapRow}>
      {FILTERS.map((f) => <Chip key={f.id} label={f.label} on={st.filter === f.id} onPress={() => set((x) => ({ ...x, filter: f.id }))} />)}
    </View>
  ) : tool === 'speed' ? (
    <View style={s.block}>
      <Text style={s.hint}>{st.clips.length > 1 ? 'Speed for the selected clip.' : 'Speed for the video.'}</Text>
      <Seg items={SPEEDS.map((v) => [v, `${v}x`])} value={(selClip || st.clips[0])?.speed} onChange={(v) => updateClip((selClip || st.clips[0]).id, { speed: v })} />
    </View>
  ) : tool === 'sound' ? (
    <View style={s.block}>
      <Range label={`Video's own sound ${Math.round(st.volume * 100)}%`} min={0} max={1} step={0.05} value={st.volume} onChange={(v) => set((x) => ({ ...x, volume: v }))} />
      <SoundPanel text={st.text} value={st.sound} onChange={(v) => set((x) => ({ ...x, sound: v }))} audition={false} />
    </View>
  ) : tool === 'voice' ? (
    <View style={s.block}>
      <TouchableOpacity style={[s.btn, s.btnPrimary]} onPress={recording ? stopVoice : startVoice}>
        {recording ? <Square size={rs(16)} color="#fff" strokeWidth={2} /> : <Mic size={rs(16)} color="#fff" strokeWidth={2} />}
        <Text style={s.btnPrimaryText}>{recording ? 'Stop' : st.voice ? 'Record again' : 'Record voiceover'}</Text>
      </TouchableOpacity>
      <Text style={s.hint}>It plays the video from the start while you talk. Headphones keep the video's sound out of it.</Text>
      {st.voice && !recording ? (
        <>
          <Range label={`Voiceover ${Math.round(st.voice.volume * 100)}%`} min={0} max={1} step={0.05} value={st.voice.volume} onChange={(v) => set((x) => ({ ...x, voice: x.voice ? { ...x.voice, volume: v } : null }))} />
          <Range label={`Video's own sound ${Math.round(st.volume * 100)}%`} min={0} max={1} step={0.05} value={st.volume} onChange={(v) => set((x) => ({ ...x, volume: v }))} />
          <Chip label="Remove voiceover" icon={<Trash2 size={rs(14)} color={T.text} strokeWidth={2} />} onPress={() => set((x) => ({ ...x, voice: null }))} />
        </>
      ) : null}
    </View>
  ) : tool === 'captions' ? (
    <View style={s.block}>
      <TouchableOpacity style={[s.btn, s.btnPrimary]} disabled={captioning} onPress={autoCaptions}>
        <Captions size={rs(16)} color="#fff" strokeWidth={2} />
        <Text style={s.btnPrimaryText}>{captioning ? 'Listening…' : captions.length ? 'Caption again' : 'Auto-captions'}</Text>
      </TouchableOpacity>
      {captions.length ? captions.map((c) => (
        <View key={c.id} style={s.capRow}>
          <TouchableOpacity style={s.capTime} onPress={() => { seek(c.at ?? 0, false); setSel(c.id); }}><Text style={s.label}>{fmtTime(c.at ?? 0)}</Text></TouchableOpacity>
          <TextInput style={[s.input, s.capInput]} value={c.text} maxLength={80} onChangeText={(v) => update(c.id, { text: v })} />
        </View>
      )) : <Text style={s.hint}>Turns what's said into timed captions you can edit.</Text>}
    </View>
  ) : selClip ? (
    <View style={s.block}>
      <View style={s.wrapRow}>
        <Text style={s.title}>Clip {st.clips.indexOf(selClip) + 1} · {fmtTime(clipLength(selClip))}</Text>
        <View style={{ flex: 1 }} />
        <TouchableOpacity style={s.mini} onPress={() => moveClip(selClip.id, -1)} accessibilityLabel="Move clip left"><ChevronLeft size={rs(16)} color={T.text} strokeWidth={2} /></TouchableOpacity>
        <TouchableOpacity style={s.mini} onPress={() => moveClip(selClip.id, 1)} accessibilityLabel="Move clip right"><ChevronRight size={rs(16)} color={T.text} strokeWidth={2} /></TouchableOpacity>
        <TouchableOpacity style={s.mini} onPress={split} accessibilityLabel="Split at playhead"><Scissors size={rs(16)} color={T.text} strokeWidth={2} /></TouchableOpacity>
        <TouchableOpacity style={s.mini} onPress={() => removeClip(selClip.id)} accessibilityLabel="Delete clip"><Trash2 size={rs(16)} color={T.text} strokeWidth={2} /></TouchableOpacity>
      </View>
      <Range label={`Starts at ${fmtTime(selClip.start)}`} min={0} max={mediaOf(selClip)?.duration || selClip.end} step={0.05} value={selClip.start}
        onChange={(v) => updateClip(selClip.id, { start: Math.min(v, selClip.end - 0.5) })} />
      <Range label={`Ends at ${fmtTime(selClip.end)}`} min={0} max={mediaOf(selClip)?.duration || selClip.end} step={0.05} value={selClip.end}
        onChange={(v) => updateClip(selClip.id, { end: Math.max(v, selClip.start + 0.5) })} />
    </View>
  ) : <Text style={s.hint}>Pick a tool, or tap a clip below to trim it.</Text>;

  const media = mediaOf(clip);
  const landscape = media?.w && media?.h && media.w / media.h >= 0.7;

  return (
    <ScrollView contentContainerStyle={s.root} keyboardShouldPersistTaps="handled">
      <View style={s.stage} onLayout={(e) => setBox(e.nativeEvent.layout)}>
        <VideoView player={player} style={StyleSheet.absoluteFill} contentFit={landscape ? 'contain' : 'cover'} nativeControls={false} pointerEvents="none" />
        {tint ? <View style={[StyleSheet.absoluteFill, { backgroundColor: tint[0], opacity: tint[1] }]} pointerEvents="none" /> : null}
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => (sel ? setSel(null) : setPlaying((p) => !p))} />
        {box ? visible.map((l) => <Layer key={l.id} l={l} box={box} selected={l.id === sel} onSelect={setSel} onMove={update} />) : null}
        {recording ? <Text style={s.rec}>Recording voice</Text> : null}
        <TouchableOpacity style={s.play} onPress={() => setPlaying((p) => !p)} accessibilityLabel={playing ? 'Pause' : 'Play'}>
          {playing ? <Pause size={rs(18)} color="#fff" strokeWidth={2} /> : <Play size={rs(18)} color="#fff" strokeWidth={2} />}
        </TouchableOpacity>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.tools}>
        {TOOLS.map(([id, label, Icon]) => (
          <TouchableOpacity key={id} style={[s.tool, tool === id && s.toolOn]} onPress={() => {
            setSel(null);
            if (id === 'text') { addLayer({ text: '', x: 0.5, y: 0.4, size: 'm', style: 'dark', kind: 'text' }); return; }
            setTool(tool === id ? null : id);
          }}>
            <Icon size={rs(20)} color={tool === id ? T.primary : T.text} strokeWidth={2} />
            <Text style={[s.toolText, tool === id && { color: T.primary }]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <View style={s.timeline}>
        <View style={s.tlHead}>
          <Text style={[s.title, over && { color: T.danger }]}>{fmtTime(t)} / {fmtTime(total)}{over ? ' · trim to 3:00' : ''}</Text>
          <View style={{ flex: 1 }} />
          <Chip label="Split" icon={<Scissors size={rs(14)} color={T.text} strokeWidth={2} />} onPress={split} />
          <Chip label="Clip" icon={<Plus size={rs(14)} color={T.text} strokeWidth={2} />} onPress={onAddClips} />
        </View>
        <View style={s.tracks} onLayout={(e) => setTlW(e.nativeEvent.layout.width || 1)} onStartShouldSetResponder={() => true}
          onResponderGrant={(e) => { setPlaying(false); seek((e.nativeEvent.locationX / tlW) * total, false); }}>
          <View style={s.clipRow}>
            {st.clips.map((c, i) => (
              <TouchableOpacity key={c.id} style={[s.clip, { flex: clipLength(c) }, clipSel === c.id && s.clipOn]}
                onPress={() => { setClipSel(c.id); setTool(null); setSel(null); seek(st.clips.slice(0, i).reduce((n, x) => n + clipLength(x), 0), false); }}>
                {thumbs[`${c.id}:${Math.round(c.start)}`] ? <Image source={{ uri: thumbs[`${c.id}:${Math.round(c.start)}`] }} style={StyleSheet.absoluteFill} /> : null}
                {c.speed !== 1 ? <Text style={s.clipSpeed}>{c.speed}x</Text> : null}
              </TouchableOpacity>
            ))}
          </View>
          {plain.map((l) => (
            <TouchableOpacity key={l.id} style={s.row} onPress={() => setSel(l.id)}>
              <View style={[s.bar, l.kind === 'sticker' && s.barSticker, sel === l.id && s.barOn, { left: pct(l.at ?? 0), width: pct((l.until ?? total) - (l.at ?? 0)) }]}>
                <Text style={s.barText} numberOfLines={1}>{l.text || 'Text'}</Text>
              </View>
            </TouchableOpacity>
          ))}
          {captions.length ? (
            <View style={s.row}>
              {captions.map((l) => <View key={l.id} style={[s.cap, sel === l.id && s.capOn, { left: pct(l.at ?? 0), width: pct((l.until ?? total) - (l.at ?? 0)) }]} />)}
            </View>
          ) : null}
          {st.voice ? <View style={s.row}><View style={[s.voiceBar, { width: pct(st.voice.seconds) }]}><Text style={s.barText}>Voiceover</Text></View></View> : null}
          <View style={[s.playhead, { left: pct(t) }]} pointerEvents="none" />
        </View>
      </View>

      <View style={s.panel}>{panel}</View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  root: { padding: SPACING.md, gap: SPACING.md, paddingBottom: SPACING.xxl },
  stage: { alignSelf: 'center', width: '64%', aspectRatio: 9 / 16, borderRadius: RADIUS.lg, overflow: 'hidden', backgroundColor: '#000' },
  play: { position: 'absolute', left: 8, bottom: 8, width: rs(36), height: rs(36), borderRadius: rs(18), alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.55)' },
  rec: { position: 'absolute', top: 8, alignSelf: 'center', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, backgroundColor: T.danger, color: '#fff', fontSize: rf(11), fontFamily: 'DMSans-Bold', overflow: 'hidden' },
  tools: { gap: SPACING.xs },
  tool: { width: rs(66), alignItems: 'center', gap: 4, paddingVertical: rs(9), borderRadius: RADIUS.md, backgroundColor: T.surface, borderWidth: 1, borderColor: 'transparent' },
  toolOn: { backgroundColor: T.primaryDim, borderColor: T.primaryBorder },
  toolText: { color: T.text, fontSize: rf(11), fontFamily: 'DMSans-Bold' },
  timeline: { padding: SPACING.sm, borderRadius: RADIUS.lg, backgroundColor: T.surface, borderWidth: 1, borderColor: T.border, gap: SPACING.sm },
  tlHead: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  tracks: { gap: 6 },
  clipRow: { flexDirection: 'row', gap: 3, height: rs(50) },
  clip: { minWidth: rs(16), borderRadius: 8, overflow: 'hidden', backgroundColor: '#000', borderWidth: 2, borderColor: 'transparent' },
  clipOn: { borderColor: T.primary },
  clipSpeed: { position: 'absolute', right: 3, bottom: 2, color: '#fff', fontSize: rf(10), fontFamily: 'DMSans-Bold', backgroundColor: 'rgba(0,0,0,0.6)', paddingHorizontal: 3, borderRadius: 4, overflow: 'hidden' },
  row: { height: rs(24), borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.03)' },
  bar: { position: 'absolute', top: 2, bottom: 2, minWidth: rs(12), borderRadius: 6, justifyContent: 'center', paddingHorizontal: 6, backgroundColor: 'rgba(179,107,255,0.28)', borderWidth: 1, borderColor: 'rgba(179,107,255,0.55)' },
  barSticker: { backgroundColor: 'rgba(251,146,60,0.25)', borderColor: 'rgba(251,146,60,0.55)' },
  barOn: { borderColor: '#fff' },
  barText: { color: '#fff', fontSize: rf(10), fontFamily: 'DMSans-Bold' },
  cap: { position: 'absolute', top: 4, bottom: 4, borderRadius: 3, backgroundColor: 'rgba(234,234,240,0.35)' },
  capOn: { backgroundColor: '#fff' },
  voiceBar: { position: 'absolute', left: 0, top: 2, bottom: 2, borderRadius: 6, justifyContent: 'center', paddingHorizontal: 6, backgroundColor: 'rgba(76,175,80,0.22)', borderWidth: 1, borderColor: 'rgba(76,175,80,0.5)' },
  playhead: { position: 'absolute', top: -4, bottom: -4, width: 2, marginLeft: -1, backgroundColor: '#fff', borderRadius: 1 },
  panel: { padding: SPACING.md, borderRadius: RADIUS.lg, backgroundColor: T.surface, borderWidth: 1, borderColor: T.border },
  block: { gap: SPACING.sm },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.xs },
  title: { color: T.textSecondary, fontSize: rf(13), fontFamily: 'DMSans-Bold' },
  label: { color: T.textSecondary, fontSize: rf(12), fontFamily: 'DMSans-Regular' },
  hint: { color: T.textSecondary, fontSize: rf(13), lineHeight: rf(19) },
  input: { color: T.text, fontSize: rf(15), padding: SPACING.sm, borderRadius: RADIUS.md, backgroundColor: T.surfaceAlt, borderWidth: 1, borderColor: T.border, minHeight: rs(44) },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, height: rs(32), paddingHorizontal: 12, borderRadius: 999, backgroundColor: T.surfaceAlt, borderWidth: 1, borderColor: T.border },
  chipOn: { backgroundColor: T.primaryDim, borderColor: T.primary },
  chipText: { color: T.text, fontSize: rf(13), fontFamily: 'DMSans-SemiBold' },
  chipTextOn: { color: T.primary },
  seg: { flexDirection: 'row', padding: 3, gap: 2, borderRadius: 999, backgroundColor: T.surfaceAlt, borderWidth: 1, borderColor: T.border },
  segBtn: { minWidth: rs(36), height: rs(30), paddingHorizontal: 10, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: T.primary },
  segText: { color: T.textSecondary, fontSize: rf(13), fontFamily: 'DMSans-Bold' },
  segTextOn: { color: '#fff' },
  mini: { width: rs(34), height: rs(34), borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: T.surfaceAlt, borderWidth: 1, borderColor: T.border },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: rs(44), borderRadius: 999, paddingHorizontal: SPACING.md },
  btnPrimary: { backgroundColor: T.primary },
  btnPrimaryText: { color: '#fff', fontSize: rf(14), fontFamily: 'DMSans-Bold' },
  stickers: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs },
  sticker: { width: rs(50), height: rs(50), borderRadius: RADIUS.md, alignItems: 'center', justifyContent: 'center', backgroundColor: T.surfaceAlt, borderWidth: 1, borderColor: T.border },
  stickerText: { fontSize: rf(26) },
  word: { width: 'auto', paddingHorizontal: 12, backgroundColor: 'rgba(255,99,74,0.16)', borderColor: 'rgba(255,99,74,0.35)' },
  wordText: { color: '#fff', fontSize: rf(13), fontFamily: 'DMSans-Bold' },
  capRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  capTime: { width: rs(46), height: rs(36), borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: T.surfaceAlt },
  capInput: { flex: 1, minHeight: rs(36), paddingVertical: 6, fontSize: rf(14) },
});
