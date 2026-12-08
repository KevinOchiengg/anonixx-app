/** Edit step: trim, hook text, word stickers, captions and the sound. Same tools as the website's
 * components/admin/studio/EditStep.tsx; joining clips, filters and speed belong in the editor the
 * video was made in. */
import React, { useEffect, useRef, useState } from 'react';
import { PanResponder, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Slider from '@react-native-community/slider';
import { VideoView, useVideoPlayer } from 'expo-video';
import { useAudioPlayer } from 'expo-audio';
import { Captions, Copy, Music, Pause, Play, Sticker, Trash2, Type } from 'lucide-react-native';
import { Overlay } from '../../../components/common/VideoOverlays';
import { fmtTime, showsAt, MAX_CLIP_SECONDS } from '../../../utils/videoEdit';
import { rf, rs, SPACING, RADIUS, HIT_SLOP } from '../../../utils/responsive';
import T from '../../../utils/theme';
import SoundPanel from './SoundPanel';
import { uploadMedia } from './drafts';
import { WORD_STICKERS, authed, clipLength, mediaOf, uid } from './model';

const SIZES = [['s', 'S'], ['m', 'M'], ['l', 'L']];
const STYLES = [['shadow', 'Plain'], ['dark', 'Dark'], ['coral', 'Coral'], ['light', 'Light']];
const MIN_LEN = 1;

const Chip = ({ label, on, onPress, icon }) => (
  <TouchableOpacity style={[s.chip, on && s.chipOn]} onPress={onPress} hitSlop={HIT_SLOP}>
    {icon}
    <Text style={[s.chipText, on && s.chipTextOn]}>{label}</Text>
  </TouchableOpacity>
);

const Seg = ({ items, value, onChange }) => (
  <View style={s.seg}>
    {items.map(([k, l]) => (
      <TouchableOpacity key={k} style={[s.segBtn, value === k && s.segOn]} onPress={() => onChange(k)}>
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

export default function StudioEdit({ s: st, set, onError }) {
  const clip = st.clip;
  const media = mediaOf(st, clip.media);
  const len = clipLength(clip);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [tool, setTool] = useState(null);
  const [sel, setSel] = useState(null);
  const [box, setBox] = useState(null);
  const [sounds, setSounds] = useState([]);
  const [captioning, setCaptioning] = useState(false);
  const player = useVideoPlayer({ uri: media.url }, (p) => { p.loop = false; });
  const soundPlayer = useAudioPlayer(null);
  const loadedSound = useRef('');
  const layer = st.layers.find((l) => l.id === sel) || null;
  const soundUrl = sounds.find((x) => x.id === st.sound?.id)?.url;

  useEffect(() => { authed('/sounds').then((d) => setSounds(d.sounds || [])).catch(() => {}); }, []);
  useEffect(() => { player.currentTime = clip.start; }, [player]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { player.volume = st.volume; }, [player, st.volume]);

  const seek = (at) => {
    const to = Math.min(Math.max(0, at), Math.max(0, len - 0.05));
    setT(to);
    player.currentTime = clip.start + to;
  };

  // Keep the playhead inside the window when it's trimmed.
  useEffect(() => { if (t > len) seek(0); }, [clip.start, clip.end]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!playing) { player.pause(); soundPlayer.pause(); return undefined; }
    player.play();
    const id = setInterval(() => {
      const ct = player.currentTime || 0;
      const out = Math.max(0, ct - clip.start);
      setT(out);
      if (ct >= clip.end - 0.05) { seek(0); return; }
      if (!soundUrl) { if (soundPlayer.playing) soundPlayer.pause(); return; }
      if (loadedSound.current !== soundUrl) { loadedSound.current = soundUrl; soundPlayer.replace({ uri: soundUrl }); }
      soundPlayer.volume = st.sound?.volume ?? 1;
      const want = out + (st.sound?.start ?? 0);
      if (Math.abs((soundPlayer.currentTime || 0) - want) > 0.4) soundPlayer.seekTo(want);
      if (!soundPlayer.playing) soundPlayer.play();
    }, 100);
    return () => clearInterval(id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, clip.start, clip.end, soundUrl, st.sound]);

  const update = (id, patch) => set((x) => ({ ...x, layers: x.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));
  const trim = (patch) => set((x) => ({ ...x, clip: { ...x.clip, ...patch } }));
  const plainCount = st.layers.filter((l) => l.kind !== 'caption').length;

  const addLayer = (l) => {
    if (plainCount >= 10) { onError('Up to 10 texts and stickers fit on one video.'); return; }
    const id = uid();
    set((x) => ({ ...x, layers: [...x.layers, { ...l, id }] }));
    setSel(id);
    setTool(null);
  };

  // The clip goes up once, then its speech comes back as timed lines on the trimmed clip's clock.
  async function autoCaptions() {
    setCaptioning(true);
    setPlaying(false);
    try {
      const remote = await uploadMedia(media);
      set((x) => ({ ...x, media: x.media.map((m) => (m.id === media.id ? { ...m, remote } : m)) }));
      const form = new FormData();
      form.append('url', remote);
      const r = await authed('/admin/studio/captions', { form });
      const lines = (r.lines || [])
        .filter((ln) => ln.until > clip.start && ln.at < clip.end)
        .map((ln) => ({ text: ln.text, at: Math.max(ln.at, clip.start) - clip.start, until: Math.min(ln.until, clip.end) - clip.start }));
      if (!lines.length) { onError('No speech found to caption.'); return; }
      set((x) => ({
        ...x,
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
  const over = len > MAX_CLIP_SECONDS + 0.5;
  const dur = media.duration || clip.end;
  const pct = (v) => `${len ? Math.min(100, Math.max(0, (v / len) * 100)) : 0}%`;

  const panel = layer ? (
    <View style={s.block}>
      <TextInput style={s.input} value={layer.text} onChangeText={(v) => update(layer.id, { text: v })} maxLength={80} multiline autoFocus
        placeholder="Type here" placeholderTextColor={T.textMuted} />
      <View style={s.wrapRow}>
        <Seg items={SIZES} value={layer.size} onChange={(v) => update(layer.id, { size: v })} />
        <Seg items={STYLES} value={layer.style} onChange={(v) => update(layer.id, { style: v })} />
      </View>
      <Text style={s.label}>{layer.at == null && layer.until == null ? 'Whole video' : `${fmtTime(layer.at ?? 0)} – ${fmtTime(layer.until ?? len)}`}</Text>
      <View style={s.wrapRow}>
        <Chip label="Starts here" onPress={() => update(layer.id, { at: Math.min(t, (layer.until ?? len) - 0.3) })} />
        <Chip label="Ends here" onPress={() => update(layer.id, { until: Math.max(t, (layer.at ?? 0) + 0.3) })} />
        {layer.at != null || layer.until != null ? <Chip label="Whole video" onPress={() => update(layer.id, { at: undefined, until: undefined })} /> : null}
        {layer.kind !== 'caption' ? <Chip label="Copy" icon={<Copy size={rs(14)} color={T.text} strokeWidth={2} />} onPress={() => addLayer({ ...layer, x: Math.min(0.9, layer.x + 0.05), y: Math.min(0.9, layer.y + 0.05) })} /> : null}
        <Chip label="Delete" icon={<Trash2 size={rs(14)} color={T.text} strokeWidth={2} />} onPress={() => { set((x) => ({ ...x, layers: x.layers.filter((l) => l.id !== layer.id) })); setSel(null); }} />
      </View>
    </View>
  ) : tool === 'stickers' ? (
    <View style={s.wrapRow}>
      {WORD_STICKERS.map((w) => (
        <TouchableOpacity key={w} style={s.word} onPress={() => addLayer({ text: w, x: 0.5, y: 0.3, size: 'm', style: 'coral', kind: 'sticker' })}>
          <Text style={s.wordText}>{w}</Text>
        </TouchableOpacity>
      ))}
    </View>
  ) : tool === 'sound' ? (
    <View style={s.block}>
      <Range label={`Video's own sound ${Math.round(st.volume * 100)}%`} min={0} max={1} step={0.05} value={st.volume} onChange={(v) => set((x) => ({ ...x, volume: v }))} />
      <SoundPanel text={st.text} value={st.sound} onChange={(v) => set((x) => ({ ...x, sound: v }))} audition={false} />
    </View>
  ) : tool === 'captions' ? (
    <View style={s.block}>
      <TouchableOpacity style={s.btn} disabled={captioning} onPress={autoCaptions}>
        <Captions size={rs(16)} color="#fff" strokeWidth={2} />
        <Text style={s.btnText}>{captioning ? 'Listening…' : captions.length ? 'Caption again' : 'Auto-captions'}</Text>
      </TouchableOpacity>
      {captions.length ? captions.map((c) => (
        <View key={c.id} style={s.capRow}>
          <TouchableOpacity style={s.capTime} onPress={() => { seek(c.at ?? 0); setSel(c.id); }}><Text style={s.label}>{fmtTime(c.at ?? 0)}</Text></TouchableOpacity>
          <TextInput style={[s.input, s.capInput]} value={c.text} maxLength={80} onChangeText={(v) => update(c.id, { text: v })} />
        </View>
      )) : <Text style={s.hint}>Turns what's said into timed captions you can edit. Most people watch with the sound off.</Text>}
    </View>
  ) : (
    <View style={s.block}>
      <Range label={`Starts at ${fmtTime(clip.start)}`} min={0} max={dur} step={0.05} value={clip.start} onChange={(v) => trim({ start: Math.min(v, clip.end - MIN_LEN) })} />
      <Range label={`Ends at ${fmtTime(clip.end)}`} min={0} max={dur} step={0.05} value={clip.end} onChange={(v) => trim({ end: Math.max(v, clip.start + MIN_LEN) })} />
      <Text style={s.hint}>Add a hook line with Text.</Text>
    </View>
  );

  const landscape = media.w && media.h && media.w / media.h >= 0.7;
  const TOOLS = [['stickers', 'Stickers', Sticker], ['captions', 'Captions', Captions], ['sound', 'Sound', Music]];

  return (
    <ScrollView contentContainerStyle={s.root} keyboardShouldPersistTaps="handled">
      <View style={s.stage} onLayout={(e) => setBox(e.nativeEvent.layout)}>
        <VideoView player={player} style={StyleSheet.absoluteFill} contentFit={landscape ? 'contain' : 'cover'} nativeControls={false} pointerEvents="none" />
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => (sel ? setSel(null) : setPlaying((p) => !p))} />
        {box ? visible.map((l) => <Layer key={l.id} l={l} box={box} selected={l.id === sel} onSelect={setSel} onMove={update} />) : null}
        <TouchableOpacity style={s.play} onPress={() => setPlaying((p) => !p)} accessibilityLabel={playing ? 'Pause' : 'Play'}>
          {playing ? <Pause size={rs(18)} color="#fff" strokeWidth={2} /> : <Play size={rs(18)} color="#fff" strokeWidth={2} />}
        </TouchableOpacity>
      </View>

      <View style={s.tools}>
        <TouchableOpacity style={s.tool} onPress={() => { setTool(null); addLayer({ text: '', x: 0.5, y: 0.4, size: 'm', style: 'dark', kind: 'text' }); }}>
          <Type size={rs(20)} color={T.text} strokeWidth={2} />
          <Text style={s.toolText}>Text</Text>
        </TouchableOpacity>
        {TOOLS.map(([id, label, Icon]) => (
          <TouchableOpacity key={id} style={[s.tool, tool === id && s.toolOn]} onPress={() => { setSel(null); setTool(tool === id ? null : id); }}>
            <Icon size={rs(20)} color={tool === id ? T.primary : T.text} strokeWidth={2} />
            <Text style={[s.toolText, tool === id && { color: T.primary }]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={s.timeline}>
        <Text style={[s.title, over && { color: T.danger }]}>{fmtTime(t)} / {fmtTime(len)}{over ? ' · trim to 3:00' : ''}</Text>
        {plain.map((l) => (
          <TouchableOpacity key={l.id} style={s.row} onPress={() => setSel(l.id)}>
            <View style={[s.bar, l.kind === 'sticker' && s.barSticker, sel === l.id && s.barOn, { left: pct(l.at ?? 0), width: pct((l.until ?? len) - (l.at ?? 0)) }]}>
              <Text style={s.barText} numberOfLines={1}>{l.text || 'Text'}</Text>
            </View>
          </TouchableOpacity>
        ))}
        {captions.length ? (
          <View style={s.row}>
            {captions.map((l) => <View key={l.id} style={[s.cap, sel === l.id && s.capOn, { left: pct(l.at ?? 0), width: pct((l.until ?? len) - (l.at ?? 0)) }]} />)}
          </View>
        ) : null}
        <Slider minimumValue={0} maximumValue={Math.max(0.1, len)} step={0.05} value={t} onSlidingStart={() => setPlaying(false)} onValueChange={seek}
          minimumTrackTintColor="#fff" maximumTrackTintColor={T.borderStrong} thumbTintColor="#fff" />
      </View>

      <View style={s.panel}>{panel}</View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  root: { padding: SPACING.md, gap: SPACING.md, paddingBottom: SPACING.xxl },
  stage: { alignSelf: 'center', width: '64%', aspectRatio: 9 / 16, borderRadius: RADIUS.lg, overflow: 'hidden', backgroundColor: '#000' },
  play: { position: 'absolute', left: 8, bottom: 8, width: rs(36), height: rs(36), borderRadius: rs(18), alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.55)' },
  tools: { flexDirection: 'row', gap: SPACING.xs },
  tool: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: rs(9), borderRadius: RADIUS.md, backgroundColor: T.surface, borderWidth: 1, borderColor: 'transparent' },
  toolOn: { backgroundColor: T.primaryDim, borderColor: T.primaryBorder },
  toolText: { color: T.text, fontSize: rf(11), fontFamily: 'DMSans-Bold' },
  timeline: { padding: SPACING.sm, borderRadius: RADIUS.lg, backgroundColor: T.surface, borderWidth: 1, borderColor: T.border, gap: 6 },
  row: { height: rs(24), borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.03)' },
  bar: { position: 'absolute', top: 2, bottom: 2, minWidth: rs(12), borderRadius: 6, justifyContent: 'center', paddingHorizontal: 6, backgroundColor: 'rgba(179,107,255,0.28)', borderWidth: 1, borderColor: 'rgba(179,107,255,0.55)' },
  barSticker: { backgroundColor: 'rgba(251,146,60,0.25)', borderColor: 'rgba(251,146,60,0.55)' },
  barOn: { borderColor: '#fff' },
  barText: { color: '#fff', fontSize: rf(10), fontFamily: 'DMSans-Bold' },
  cap: { position: 'absolute', top: 4, bottom: 4, borderRadius: 3, backgroundColor: 'rgba(234,234,240,0.35)' },
  capOn: { backgroundColor: '#fff' },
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
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: rs(44), borderRadius: 999, paddingHorizontal: SPACING.md, backgroundColor: T.primary },
  btnText: { color: '#fff', fontSize: rf(14), fontFamily: 'DMSans-Bold' },
  word: { height: rs(44), paddingHorizontal: 14, borderRadius: RADIUS.md, justifyContent: 'center', backgroundColor: 'rgba(255,99,74,0.16)', borderWidth: 1, borderColor: 'rgba(255,99,74,0.35)' },
  wordText: { color: '#fff', fontSize: rf(13), fontFamily: 'DMSans-Bold' },
  capRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  capTime: { width: rs(46), height: rs(36), borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: T.surfaceAlt },
  capInput: { flex: 1, minHeight: rs(36), paddingVertical: 6, fontSize: rf(14) },
});
