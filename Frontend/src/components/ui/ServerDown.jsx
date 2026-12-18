import React, { useEffect, useRef, useState } from 'react';
import { AppState, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { WifiOff, X } from 'lucide-react-native';
import { API_BASE_URL } from '../../config/api';
import T from '../../utils/theme';
import { announceReconnected } from '../../utils/reconnect';
import { rf, rp } from '../../utils/responsive';

const HEALTH_URL = `${API_BASE_URL}/health`;
const NET_URL = 'https://www.gstatic.com/generate_204';
const BAD_STATUS = new Set([502, 503, 504]);
const CONFIRM_GAP_MS = 4000;
const RETRY_MS = 6000;
const TIMEOUT_MS = 8000;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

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

// Shows only when the phone's own internet is down; a server outage is tracked silently so screens still resume on reconnect.
export default function ServerDown() {
  const [state, setState] = useState('up');
  const [hidden, setHidden] = useState(false);
  const [checking, setChecking] = useState(false);
  const checkNow = useRef(async () => {});

  useEffect(() => {
    const native = global.fetch;
    let confirming = false;
    let down = false;
    let retry;

    const serverUp = () => reachable(native, HEALTH_URL);
    const netUp = () => reachable(native, NET_URL, 204);
    const why = async () => ((await netUp()) ? 'down' : 'offline');

    const recovered = () => {
      down = false;
      clearTimeout(retry);
      setState('up');
      setHidden(false);
      announceReconnected();
    };

    const check = async () => {
      if (await serverUp()) return recovered();
      setState(await why());
      poll();
    };

    const poll = (delay = RETRY_MS) => {
      clearTimeout(retry);
      retry = setTimeout(check, delay);
    };

    checkNow.current = async () => {
      clearTimeout(retry);
      await check();
    };

    const confirm = async () => {
      if (confirming || down) return;
      confirming = true;
      try {
        if (await serverUp()) return;
        await wait(CONFIRM_GAP_MS);
        if (await serverUp()) return;
        down = true;
        setHidden(false);
        setState(await why());
        poll();
      } finally {
        confirming = false;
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

  if (state !== 'offline' || hidden) return null;

  const tryAgain = async () => {
    setChecking(true);
    try {
      await checkNow.current();
    } finally {
      setChecking(false);
    }
  };

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={() => setHidden(true)}>
      <View style={s.backdrop}>
        <View style={s.card} accessibilityRole="alert" accessibilityLiveRegion="assertive">
          <Pressable style={s.close} onPress={() => setHidden(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close">
            <X size={18} strokeWidth={2} color={T.textSecondary} />
          </Pressable>
          <View style={s.icon}><WifiOff size={24} strokeWidth={2} color={T.primary} /></View>
          <Text style={s.title}>You're offline.</Text>
          <Text style={s.body}>Check your internet connection.</Text>
          <Pressable
            style={({ pressed }) => [s.btn, (pressed || checking) && { opacity: 0.75 }]}
            onPress={tryAgain}
            disabled={checking}
            accessibilityRole="button"
          >
            <Text style={s.btnText}>{checking ? 'Checking…' : 'Try again'}</Text>
          </Pressable>
          <Text style={s.hint}>Closes by itself once you're back.</Text>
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
  close: { position: 'absolute', top: rp(10), right: rp(10), width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  icon: { width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,99,74,0.12)' },
  title: { marginTop: rp(4), marginBottom: rp(6), fontFamily: 'Fraunces-SemiBoldItalic', fontSize: rf(24), color: T.text, textAlign: 'center' },
  body: { fontFamily: 'DMSans-Regular', fontSize: rf(14), lineHeight: rf(21), color: T.textSecondary, textAlign: 'center' },
  hint: { marginTop: rp(14), fontFamily: 'DMSans-Regular', fontSize: rf(12), color: T.textMuted },
  btn: { marginTop: rp(18), paddingVertical: rp(11), paddingHorizontal: rp(28), borderRadius: 999, backgroundColor: T.primary },
  btnText: { fontFamily: 'DMSans-Bold', fontSize: rf(15), color: '#fff' },
});
