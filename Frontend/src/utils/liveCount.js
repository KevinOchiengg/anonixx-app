/** People online right now (super admin). One shared poll however many slides show it. Web twin: Web/lib/liveCount.ts. */
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { apiFetch } from '../screens/admin/adminShared';

const EVERY = 20000;
let count = 0;
let users = 0;
let timer = null;
let appSub = null;
const subs = new Set();

function load() {
  if (AppState.currentState !== 'active') return;
  apiFetch('/admin/live/count')
    .then((r) => { if (r.ok && typeof r.data?.total === 'number') { count = r.data.total; subs.forEach((f) => f()); } })
    .catch(() => {});
}

function start() {
  if (users++ > 0) return;
  load();
  timer = setInterval(load, EVERY);
  appSub = AppState.addEventListener('change', (s) => { if (s === 'active') load(); });
}

function stop() {
  if (--users > 0) return;
  clearInterval(timer);
  appSub?.remove();
}

const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };

export function useLiveCount(on) {
  useEffect(() => {
    if (!on) return undefined;
    start();
    return stop;
  }, [on]);
  return useSyncExternalStore(subscribe, () => count);
}
