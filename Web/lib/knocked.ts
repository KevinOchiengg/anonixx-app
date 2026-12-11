"use client";
import { useSyncExternalStore } from "react";
import { api } from "./api";

const ids = new Set<string>();
const subs = new Set<() => void>();
let loading = false;

const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

export function markKnocked(dropId: string) {
  ids.add(dropId);
  emit();
}

/** Drops you have a knock waiting on, so their button reads "Knocked". */
export function loadKnocked() {
  if (loading) return;
  loading = true;
  api<{ requests: { target_id: string; status: string }[] }>("/unlock-requests/sent")
    .then((r) => { r.requests.forEach((q) => { if (q.status === "pending") ids.add(q.target_id); }); emit(); })
    .catch(() => { loading = false; });
}

export function useKnocked(dropId: string) {
  return useSyncExternalStore(subscribe, () => ids.has(dropId), () => false);
}
