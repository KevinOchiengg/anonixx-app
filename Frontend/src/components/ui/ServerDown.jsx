import React, { useEffect, useRef, useState } from 'react';
import { Animated, AppState, Easing, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { API_BASE_URL } from '../../config/api';
import T from '../../utils/theme';
import { rf, rp } from '../../utils/responsive';

const HEALTH_URL = `${API_BASE_URL}/health`;
const NET_URL = 'https://www.gstatic.com/generate_204';
const BAD_STATUS = new Set([502, 503, 504]);
const CONFIRM_GAP_MS = 4000;
const RETRY_MS = 10000;
const TIMEOUT_MS = 8000;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const COPY = {
  down: { title: 'Back in a moment.', body: 'Anonixx is catching its breath. Nothing you shared is lost.', hint: 'Checking again on its own.' },
  offline: { title: "You're offline.", body: 'Check your internet connection.', hint: '' },
  back: { title: "We're back.", body: "Everything's running again." },
};

async function reachable(fetcher, url, status) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetcher(url, { signal: ctl.signal, headers: { 'Cache-Control': 'no-cache' } });
    return status ? res.status === status : res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function Pulse({ ok }) {
  const ring = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (ok) return undefined;
    const loop = Animated.loop(Animated.timing(ring, { toValue: 1, duration: 1800, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [ok, ring]);
  const color = ok ? T.success : T.primary;
  return (
    <View style={s.pulseBox}>
      {ok ? null : (
        <Animated.View
          style={[s.ring, { borderColor: color, opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }), transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 3.2] }) }] }]}
        />
      )}
      <View style={[s.dot, { backgroundColor: color }]} />
    </View>
  );
}

export default function ServerDown() {
  const [state, setState] = useState('up');

  useEffect(() => {
    const native = global.fetch;
    let checking = false;
    let down = false;
    let retry;

    const serverUp = () => reachable(native, HEALTH_URL);
    const netUp = () => reachable(native, NET_URL, 204);
    const why = async () => ((await netUp()) ? 'down' : 'offline');

    const poll = (delay = RETRY_MS) => {
      clearTimeout(retry);
      retry = setTimeout(async () => {
        if (await serverUp()) {
          down = false;
          setState('back');
        } else {
          setState(await why());
          poll();
        }
      }, delay);
    };

    const confirm = async () => {
      if (checking || down) return;
      checking = true;
      try {
        if (await serverUp()) return;
        await wait(CONFIRM_GAP_MS);
        if (await serverUp()) return;
        down = true;
        setState(await why());
        poll();
      } finally {
        checking = false;
      }
    };

    global.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input?.url || '';
      if (!url.startsWith(API_BASE_URL)) return native(input, init);
      try {
        const res = await native(input, init);
        if (BAD_STATUS.has(res.status)) confirm();
        return res;
      } catch (e) {
        if (e?.name !== 'AbortError') confirm();
        throw e;
      }
    };

    const sub = AppState.addEventListener('change', (next) => { if (next === 'active' && down) poll(0); });
    return () => {
      global.fetch = native;
      clearTimeout(retry);
      sub.remove();
    };
  }, []);

  if (state === 'up') return null;
  const back = state === 'back';
  const copy = COPY[state];

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={() => {}}>
      <View style={s.backdrop}>
        <View style={s.card} accessibilityRole="alert" accessibilityLiveRegion="assertive">
          <Pulse ok={back} />
          <Text style={s.title}>{copy.title}</Text>
          <Text style={s.body}>{copy.body}</Text>
          {back ? (
            <Pressable style={({ pressed }) => [s.btn, pressed && { opacity: 0.85 }]} onPress={() => setState('up')} accessibilityRole="button">
              <Text style={s.btnText}>Continue</Text>
            </Pressable>
          ) : (
            copy.hint ? <Text style={s.hint}>{copy.hint}</Text> : null
          )}
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: rp(16), backgroundColor: 'rgba(7,10,17,0.88)' },
  card: {
    width: '100%', maxWidth: 340, alignItems: 'center', paddingTop: rp(28), paddingBottom: rp(24), paddingHorizontal: rp(22),
    borderRadius: 22, backgroundColor: T.surface, borderWidth: 1, borderColor: T.borderStrong,
  },
  pulseBox: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: 14, height: 14, borderRadius: 7, borderWidth: 2 },
  dot: { width: 14, height: 14, borderRadius: 7 },
  title: { marginTop: rp(4), marginBottom: rp(6), fontFamily: 'Fraunces-SemiBoldItalic', fontSize: rf(24), color: T.text, textAlign: 'center' },
  body: { fontFamily: 'DMSans-Regular', fontSize: rf(14), lineHeight: rf(21), color: T.textSecondary, textAlign: 'center' },
  hint: { marginTop: rp(16), fontFamily: 'DMSans-Regular', fontSize: rf(12), color: T.textMuted },
  btn: { marginTop: rp(18), paddingVertical: rp(11), paddingHorizontal: rp(28), borderRadius: 999, backgroundColor: T.primary },
  btnText: { fontFamily: 'DMSans-Bold', fontSize: rf(15), color: '#fff' },
});
