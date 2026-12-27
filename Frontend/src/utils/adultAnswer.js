/** A guest's own answer to "Are you 18 or older?", kept on this device. Web twin: Web/lib/adultAnswer.ts. */
import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'anonixx.adult.v1';
const listeners = new Set();
let answer;   // undefined until storage is read, then 'yes', 'no' or null

const set = (next) => { answer = next; listeners.forEach((l) => l()); };

AsyncStorage.getItem(KEY)
  .then((saved) => { if (answer === undefined) set(saved === 'yes' || saved === 'no' ? saved : null); })
  .catch(() => { if (answer === undefined) set(null); });

export function answerAdult(next) {
  set(next);
  AsyncStorage.setItem(KEY, next).catch(() => { /* memory holds it this session */ });
}

const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };
export const useAdultAnswer = () => useSyncExternalStore(subscribe, () => answer);

export const isAdultDrop = (p) => p?.sensitivity === 'mature' || p?.kind === 'hookup';
