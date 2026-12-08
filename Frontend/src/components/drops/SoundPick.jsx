/** The track behind a drop: matched to the words as they're typed, swappable, or none.
 * Same as Web components/compose/SoundPick.tsx. */
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { Check, Music, Pause, Play, VolumeX } from 'lucide-react-native';
import { API_BASE_URL } from '../../config/api';
import { rs, rf, SPACING, RADIUS, HIT_SLOP } from '../../utils/responsive';
import T from '../../utils/theme';

export const NO_CHOICE = { id: '', off: false, auto: true };
const MATCH_AFTER_MS = 900;
const MIN_CHARS = 12;

/** The drop fields for a choice: the track, flagged when it was the automatic pick, or none. */
export function soundFields(c) {
  if (c.off) return { sound_off: true };
  return c.id ? { sound_id: c.id, sound_auto: c.auto } : {};
}

export default function SoundPick({ text, kind, value, onChange }) {
  const [picks, setPicks] = useState([]);
  const [library, setLibrary] = useState(null);
  const [open, setOpen] = useState(false);
  const [playingId, setPlayingId] = useState('');
  const player = useAudioPlayer(null);
  const status = useAudioPlayerStatus(player);
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };

  const body = (text || '').trim();
  useEffect(() => {
    if (body.length < MIN_CHARS) return undefined;
    const t = setTimeout(async () => {
      try {
        const token = await AsyncStorage.getItem('token');
        const res = await fetch(`${API_BASE_URL}/api/v1/sounds/match`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify({ text: body, kind }),
        });
        if (!res.ok) return;
        const { sounds } = await res.json();
        setPicks(sounds || []);
        const { value: v, onChange: set } = latest.current;
        if (v.auto && !v.off) set({ id: sounds?.[0]?.id || '', off: false, auto: true });
      } catch { /* keep what's shown */ }
    }, MATCH_AFTER_MS);
    return () => clearTimeout(t);
  }, [body, kind]);

  useEffect(() => {
    if (!open || library) return;
    fetch(`${API_BASE_URL}/api/v1/sounds`)
      .then((r) => r.json())
      .then((d) => setLibrary(d?.sounds || []))
      .catch(() => setLibrary([]));
  }, [open, library]);

  useEffect(() => { if (status.didJustFinish) setPlayingId(''); }, [status.didJustFinish]);
  useEffect(() => () => { try { player.pause(); } catch { /* released */ } }, [player]);

  const all = [...picks, ...(library || []).filter((s) => !picks.some((p) => p.id === s.id))];
  const current = all.find((s) => s.id === value.id) || null;

  const listen = (snd) => {
    if (playingId === snd.id) { player.pause(); setPlayingId(''); return; }
    player.replace({ uri: snd.url });
    player.play();
    setPlayingId(snd.id);
  };
  const choose = (c) => { onChange(c); setOpen(false); };

  if (!current && !value.off && !picks.length) return null;

  const playBtn = (snd) => (
    <TouchableOpacity style={s.play} onPress={() => listen(snd)} hitSlop={HIT_SLOP}
      accessibilityLabel={playingId === snd.id ? `Stop ${snd.title}` : `Listen to ${snd.title}`}>
      {playingId === snd.id ? <Pause size={rs(15)} color={T.text} strokeWidth={2} /> : <Play size={rs(15)} color={T.text} strokeWidth={2} />}
    </TouchableOpacity>
  );

  return (
    <View style={s.wrap}>
      <View style={s.now}>
        <View style={s.ico}>
          {value.off ? <VolumeX size={rs(16)} color={T.primary} strokeWidth={2} /> : <Music size={rs(16)} color={T.primary} strokeWidth={2} />}
        </View>
        <Text style={s.title} numberOfLines={1}>{value.off ? 'No sound' : current?.title || 'Picking a sound…'}</Text>
        {current && !value.off ? playBtn(current) : null}
        <TouchableOpacity onPress={() => setOpen((o) => !o)} hitSlop={HIT_SLOP} accessibilityState={{ expanded: open }}>
          <Text style={s.change}>{open ? 'Done' : 'Change'}</Text>
        </TouchableOpacity>
      </View>
      {open ? (
        <View style={s.list}>
          {all.map((snd) => {
            const on = !value.off && value.id === snd.id;
            return (
              <View key={snd.id} style={s.row}>
                <TouchableOpacity style={s.opt} onPress={() => choose({ id: snd.id, off: false, auto: false })}>
                  {on ? <Check size={rs(15)} color={T.primary} strokeWidth={2} /> : <Music size={rs(15)} color={T.textSecondary} strokeWidth={2} />}
                  <Text style={[s.optText, on && s.optOn]} numberOfLines={1}>{snd.title}</Text>
                </TouchableOpacity>
                {playBtn(snd)}
              </View>
            );
          })}
          {library === null ? <Text style={s.more}>Loading more sounds…</Text> : null}
          <TouchableOpacity style={s.opt} onPress={() => choose({ id: '', off: true, auto: false })}>
            <VolumeX size={rs(15)} color={value.off ? T.primary : T.textSecondary} strokeWidth={2} />
            <Text style={[s.optText, value.off && s.optOn]}>No sound</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: SPACING.xs, marginVertical: SPACING.sm },
  now: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, padding: SPACING.sm,
    borderRadius: RADIUS.lg, backgroundColor: T.surface, borderWidth: 1, borderColor: T.border,
  },
  ico: { width: rs(30), height: rs(30), borderRadius: rs(10), alignItems: 'center', justifyContent: 'center', backgroundColor: T.primaryDim },
  title: { flex: 1, color: T.text, fontSize: rf(14), fontFamily: 'DMSans-SemiBold' },
  play: { width: rs(32), height: rs(32), borderRadius: rs(16), borderWidth: 1, borderColor: T.border, alignItems: 'center', justifyContent: 'center' },
  change: { color: T.primary, fontSize: rf(13), fontFamily: 'DMSans-Bold', paddingHorizontal: 2 },
  list: { padding: SPACING.xs, borderRadius: RADIUS.lg, backgroundColor: T.surface, borderWidth: 1, borderColor: T.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  opt: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingVertical: rs(10), paddingHorizontal: rs(10) },
  optText: { flex: 1, color: T.text, fontSize: rf(14), fontFamily: 'DMSans-Regular' },
  optOn: { color: T.primary, fontFamily: 'DMSans-Bold' },
  more: { padding: rs(10), color: T.textSecondary, fontSize: rf(13) },
});
