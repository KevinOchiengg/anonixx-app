/** The track over the drop: best fits for the words first, then the library, with start point and
 * level. Same as the website's components/admin/studio/SoundPanel.tsx. */
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Slider from '@react-native-community/slider';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { Check, Music, Pause, Play, VolumeX } from 'lucide-react-native';
import { API_BASE_URL } from '../../../config/api';
import { rf, rs, SPACING, RADIUS, HIT_SLOP } from '../../../utils/responsive';
import { fmtTime } from '../../../utils/videoEdit';
import T from '../../../utils/theme';
import { authed } from './model';

export default function SoundPanel({ text, value, onChange, audition = true }) {
  const [library, setLibrary] = useState([]);
  const [fits, setFits] = useState([]);
  const [hearing, setHearing] = useState('');
  const player = useAudioPlayer(null);
  const status = useAudioPlayerStatus(player);
  const latest = useRef(value);
  latest.current = value;

  useEffect(() => {
    fetch(`${API_BASE_URL}/api/v1/sounds`).then((r) => r.json()).then((d) => setLibrary(d?.sounds || [])).catch(() => {});
    return () => { try { player.pause(); } catch { /* released */ } };
  }, [player]);

  const body = (text || '').trim();
  useEffect(() => {
    if (body.length < 12) return undefined;
    const t = setTimeout(() => {
      authed('/sounds/match', { body: { text: body, kind: 'confession' } })
        .then((r) => {
          setFits(r.sounds || []);
          const v = latest.current;
          if ((!v || v.auto) && r.sounds?.[0]) onChange({ id: r.sounds[0].id, auto: true, start: v?.start ?? 0, volume: v?.volume ?? 1 });
        })
        .catch(() => {});
    }, 900);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [body]);

  useEffect(() => { if (status.didJustFinish) setHearing(''); }, [status.didJustFinish]);

  const all = [...fits, ...library.filter((s) => !fits.some((f) => f.id === s.id))];
  const current = all.find((s) => s.id === value?.id) || null;
  const length = hearing === current?.id && status.duration ? status.duration : 0;

  const listen = (snd) => {
    if (hearing === snd.id) { player.pause(); setHearing(''); return; }
    player.replace({ uri: snd.url });
    player.volume = value?.id === snd.id ? value.volume : 1;
    if (value?.id === snd.id && value.start) player.seekTo(value.start);
    player.play();
    setHearing(snd.id);
  };

  if (!all.length) return <Text style={s.hint}>No sounds yet. Add some on the website's Sounds page.</Text>;

  const row = (snd) => {
    const on = value?.id === snd.id;
    return (
      <View key={snd.id} style={s.row}>
        <TouchableOpacity style={s.opt} onPress={() => onChange({ id: snd.id, auto: false, start: 0, volume: value?.volume ?? 1 })}>
          {on ? <Check size={rs(16)} color={T.primary} strokeWidth={2} /> : <Music size={rs(16)} color={T.textSecondary} strokeWidth={2} />}
          <Text style={[s.optText, on && s.optOn]} numberOfLines={1}>{snd.title}</Text>
        </TouchableOpacity>
        {audition ? (
          <TouchableOpacity style={s.play} onPress={() => listen(snd)} hitSlop={HIT_SLOP} accessibilityLabel={hearing === snd.id ? `Stop ${snd.title}` : `Listen to ${snd.title}`}>
            {hearing === snd.id ? <Pause size={rs(15)} color={T.text} strokeWidth={2} /> : <Play size={rs(15)} color={T.text} strokeWidth={2} />}
          </TouchableOpacity>
        ) : null}
      </View>
    );
  };

  return (
    <View style={s.wrap}>
      {value && current ? (
        <>
          <Text style={s.label}>Start at {fmtTime(value.start)}</Text>
          <Slider minimumValue={0} maximumValue={Math.max(30, length - 5)} step={0.5} value={value.start}
            minimumTrackTintColor={T.primary} maximumTrackTintColor={T.borderStrong} thumbTintColor={T.primary}
            onSlidingComplete={(v) => onChange({ ...value, auto: false, start: v })} />
          <Text style={s.label}>Sound level {Math.round(value.volume * 100)}%</Text>
          <Slider minimumValue={0.1} maximumValue={1} step={0.05} value={value.volume}
            minimumTrackTintColor={T.primary} maximumTrackTintColor={T.borderStrong} thumbTintColor={T.primary}
            onSlidingComplete={(v) => onChange({ ...value, volume: v })} />
        </>
      ) : null}
      {fits.length ? <Text style={s.head}>Fits these words</Text> : null}
      {fits.map(row)}
      {library.length > fits.length ? <Text style={s.head}>All sounds</Text> : null}
      {library.filter((x) => !fits.some((f) => f.id === x.id)).map(row)}
      <TouchableOpacity style={s.opt} onPress={() => onChange(null)}>
        <VolumeX size={rs(16)} color={!value ? T.primary : T.textSecondary} strokeWidth={2} />
        <Text style={[s.optText, !value && s.optOn]}>No sound</Text>
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: 2 },
  hint: { color: T.textSecondary, fontSize: rf(13) },
  label: { color: T.textSecondary, fontSize: rf(12), marginTop: SPACING.xs },
  head: { color: T.textSecondary, fontSize: rf(12), fontFamily: 'DMSans-Bold', marginTop: SPACING.sm, marginBottom: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  opt: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingVertical: rs(10), paddingHorizontal: rs(6), borderRadius: RADIUS.md },
  optText: { flex: 1, color: T.text, fontSize: rf(14), fontFamily: 'DMSans-Regular' },
  optOn: { color: T.primary, fontFamily: 'DMSans-Bold' },
  play: { width: rs(32), height: rs(32), borderRadius: rs(16), borderWidth: 1, borderColor: T.border, alignItems: 'center', justifyContent: 'center' },
});
