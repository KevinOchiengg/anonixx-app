/** Records in segments like TikTok: tap to record, tap to pause, each piece becomes a clip. */
import React, { useEffect, useRef, useState } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, RefreshCw, Timer, Undo2, X } from 'lucide-react-native';
import { rf, rs, SPACING, HIT_SLOP } from '../../../utils/responsive';
import T from '../../../utils/theme';

const LIMITS = [15, 60, 180];
const COUNTDOWNS = [0, 3, 10];

export default function StudioCamera({ visible, onDone, onClose }) {
  const insets = useSafeAreaInsets();
  const cam = useRef(null);
  const [camPerm, askCam] = useCameraPermissions();
  const [micPerm, askMic] = useMicrophonePermissions();
  const [facing, setFacing] = useState('front');
  const [limit, setLimit] = useState(60);
  const [countdown, setCountdown] = useState(0);
  const [count, setCount] = useState(0);
  const [segments, setSegments] = useState([]);
  const [recording, setRecording] = useState(false);
  const [live, setLive] = useState(0);
  const startedAt = useRef(0);
  const used = segments.reduce((n, x) => n + x.seconds, 0);

  useEffect(() => {
    if (!visible) return;
    if (camPerm && !camPerm.granted && camPerm.canAskAgain) askCam();
    if (micPerm && !micPerm.granted && micPerm.canAskAgain) askMic();
  }, [visible, camPerm, micPerm, askCam, askMic]);

  useEffect(() => {
    if (!recording) return undefined;
    const t = setInterval(() => setLive((Date.now() - startedAt.current) / 1000), 100);
    return () => clearInterval(t);
  }, [recording]);

  useEffect(() => { if (!visible) { setSegments([]); setRecording(false); setLive(0); } }, [visible]);

  const begin = async () => {
    if (!cam.current) return;
    setRecording(true);
    startedAt.current = Date.now();
    try {
      const res = await cam.current.recordAsync({ maxDuration: Math.max(1, limit - used) });
      const seconds = (Date.now() - startedAt.current) / 1000;
      if (res?.uri && seconds > 0.4) setSegments((l) => [...l, { uri: res.uri, seconds }]);
    } catch { /* stopped before it started */ }
    setRecording(false);
    setLive(0);
  };

  const press = () => {
    if (recording) { cam.current?.stopRecording(); return; }
    if (used >= limit) return;
    if (!countdown) { begin(); return; }
    let n = countdown;
    setCount(n);
    const t = setInterval(() => {
      n -= 1;
      setCount(n);
      if (n <= 0) { clearInterval(t); begin(); }
    }, 1000);
  };

  const allowed = camPerm?.granted && micPerm?.granted;
  const pct = Math.min(1, (used + live) / limit);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={s.root}>
        {allowed ? (
          <CameraView ref={cam} style={StyleSheet.absoluteFill} facing={facing} mode="video" videoQuality="1080p" />
        ) : (
          <View style={s.center}>
            <Text style={s.msg}>Allow the camera and microphone to record here.</Text>
            <TouchableOpacity style={s.allow} onPress={() => { askCam(); askMic(); }}><Text style={s.allowText}>Allow</Text></TouchableOpacity>
          </View>
        )}
        <View style={[s.bar, { marginTop: insets.top + SPACING.sm }]}>
          {segments.map((x, i) => <View key={i} style={[s.seg, { flex: x.seconds / limit }]} />)}
          <View style={{ flex: Math.max(0, 1 - used / limit) }} />
        </View>
        <View style={[s.liveBar, { top: insets.top + SPACING.sm, width: `${pct * 100}%` }]} pointerEvents="none" />
        <View style={s.top}>
          <TouchableOpacity style={s.round} onPress={onClose} hitSlop={HIT_SLOP} accessibilityLabel="Close camera"><X size={rs(22)} color="#fff" strokeWidth={2} /></TouchableOpacity>
          <View style={s.chips}>
            {LIMITS.map((l) => (
              <TouchableOpacity key={l} style={[s.chip, limit === l && s.chipOn]} disabled={segments.length > 0} onPress={() => setLimit(l)}>
                <Text style={[s.chipText, limit === l && s.chipTextOn]}>{l < 60 ? `${l}s` : `${l / 60}m`}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <View style={s.side}>
            <TouchableOpacity style={s.round} disabled={recording} onPress={() => setFacing((f) => (f === 'front' ? 'back' : 'front'))} accessibilityLabel="Flip camera"><RefreshCw size={rs(20)} color="#fff" strokeWidth={2} /></TouchableOpacity>
            <TouchableOpacity style={[s.round, countdown > 0 && s.roundOn]} onPress={() => setCountdown((c) => COUNTDOWNS[(COUNTDOWNS.indexOf(c) + 1) % COUNTDOWNS.length])} accessibilityLabel={`Timer ${countdown ? `${countdown} seconds` : 'off'}`}>
              <Timer size={rs(20)} color="#fff" strokeWidth={2} />
              {countdown ? <Text style={s.badge}>{countdown}s</Text> : null}
            </TouchableOpacity>
          </View>
        </View>
        {count > 0 ? <View style={s.center} pointerEvents="none"><Text style={s.count}>{count}</Text></View> : null}
        <View style={[s.foot, { paddingBottom: insets.bottom + SPACING.lg }]}>
          <TouchableOpacity style={s.round} disabled={!segments.length || recording} onPress={() => setSegments((l) => l.slice(0, -1))} accessibilityLabel="Delete last take">
            <Undo2 size={rs(20)} color="#fff" strokeWidth={2} />
          </TouchableOpacity>
          <TouchableOpacity style={s.shutter} onPress={press} disabled={!allowed || count > 0 || (!recording && used >= limit)} accessibilityLabel={recording ? 'Pause recording' : 'Record'}>
            <View style={[s.shutterIn, recording && s.shutterRec]} />
          </TouchableOpacity>
          <TouchableOpacity style={[s.round, s.roundOn]} disabled={!segments.length || recording} onPress={() => onDone(segments)} accessibilityLabel="Use these takes">
            <Check size={rs(22)} color="#fff" strokeWidth={2} />
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  center: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', padding: SPACING.lg, gap: SPACING.md },
  msg: { color: '#fff', fontSize: rf(15), textAlign: 'center' },
  allow: { paddingHorizontal: SPACING.lg, paddingVertical: SPACING.sm, borderRadius: 999, backgroundColor: T.primary },
  allowText: { color: '#fff', fontFamily: 'DMSans-Bold', fontSize: rf(14) },
  bar: { flexDirection: 'row', height: 5, marginHorizontal: SPACING.md, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden', gap: 2 },
  seg: { backgroundColor: T.primary },
  liveBar: { position: 'absolute', left: SPACING.md, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,99,74,0.5)' },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', padding: SPACING.md },
  chips: { flexDirection: 'row', gap: 6 },
  chip: { paddingHorizontal: 12, height: 30, borderRadius: 15, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)' },
  chipOn: { backgroundColor: '#fff' },
  chipText: { color: '#fff', fontFamily: 'DMSans-Bold', fontSize: rf(13) },
  chipTextOn: { color: '#0b0f18' },
  side: { gap: SPACING.sm },
  round: { width: rs(44), height: rs(44), borderRadius: rs(22), alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)' },
  roundOn: { backgroundColor: T.primary },
  badge: { position: 'absolute', bottom: -4, right: -4, color: '#fff', fontSize: rf(10), fontFamily: 'DMSans-Bold', backgroundColor: T.primary, borderRadius: 8, paddingHorizontal: 4, overflow: 'hidden' },
  count: { color: '#fff', fontSize: rf(110), fontFamily: 'DMSans-Bold' },
  foot: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingTop: SPACING.lg },
  shutter: { width: rs(80), height: rs(80), borderRadius: rs(40), borderWidth: 5, borderColor: 'rgba(255,255,255,0.9)', alignItems: 'center', justifyContent: 'center' },
  shutterIn: { width: rs(60), height: rs(60), borderRadius: rs(30), backgroundColor: T.primary },
  shutterRec: { width: rs(28), height: rs(28), borderRadius: rs(7) },
});
