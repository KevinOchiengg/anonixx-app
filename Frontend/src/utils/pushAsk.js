/** Asks to turn notifications on after a knock or a first message (web twin: Web/lib/pushAsk.ts). */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Device from 'expo-device';
import { Linking } from 'react-native';
import { registerPushToken } from '../context/AuthContext';
import { confirm } from './confirm';

let Notifications = null;
try { Notifications = require('expo-notifications'); } catch { /* not available */ }

const KEY = 'anonixx.pushAsk';
const GAP = 7 * 24 * 60 * 60 * 1000;

export async function canAskPush() {
  if (!Notifications || !Device.isDevice) return false;
  try {
    const { status } = await Notifications.getPermissionsAsync();
    if (status === 'granted') return false;
    return Date.now() - Number((await AsyncStorage.getItem(KEY)) || 0) >= GAP;
  } catch {
    return false;
  }
}

export function markPushAsked() {
  AsyncStorage.setItem(KEY, String(Date.now())).catch(() => {});
}

/** Asks the phone again when it still can; otherwise opens the app's settings. */
export async function turnOnPush() {
  try {
    const { canAskAgain } = await Notifications.getPermissionsAsync();
    if (!canAskAgain) return Linking.openSettings();
    const token = await AsyncStorage.getItem('token');
    if (token) await registerPushToken(token);
  } catch { /* nothing to do */ }
}

export async function offerPush() {
  if (!(await canAskPush())) return;
  markPushAsked();
  const ok = await confirm({
    title: 'Know when they reply.',
    message: "We'll ping you, even with Anonixx closed.",
    icon: 'bell',
    tone: 'success',
    confirmLabel: 'Turn on',
    cancelLabel: 'Not now',
  });
  if (ok) await turnOnPush();
}
