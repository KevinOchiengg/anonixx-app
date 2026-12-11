import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL } from '../config/api';

const ids = new Set();
const subs = new Set();
let loading = false;

const emit = () => subs.forEach((f) => f());
const subscribe = (f) => { subs.add(f); return () => { subs.delete(f); }; };

export function markKnocked(dropId) {
  ids.add(dropId);
  emit();
}

/** Drops you have a knock waiting on, so their button reads "Knocked" (web twin: Web/lib/knocked.ts). */
export async function loadKnocked() {
  if (loading) return;
  loading = true;
  try {
    const token = await AsyncStorage.getItem('token');
    if (!token) throw new Error('signed out');
    const res = await fetch(`${API_BASE_URL}/api/v1/unlock-requests/sent`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(String(res.status));
    const { requests = [] } = await res.json();
    requests.forEach((q) => { if (q.status === 'pending') ids.add(q.target_id); });
    emit();
  } catch {
    loading = false;
  }
}

export function useKnocked(dropId) {
  return useSyncExternalStore(subscribe, () => ids.has(dropId));
}
