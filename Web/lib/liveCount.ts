"use client";
// People online right now (super admin). One shared poll however many slides show it.
import { useEffect, useSyncExternalStore } from "react";
import { api } from "./api";

const EVERY = 20_000;
let count = 0;
let users = 0;
let timer: number | undefined;
const subs = new Set<() => void>();

function load() {
  if (document.visibilityState !== "visible") return;
  api<{ total: number }>("/admin/live/count")
    .then((r) => { count = r.total; subs.forEach((f) => f()); })
    .catch(() => {});
}

function start() {
  if (users++ > 0) return;
  load();
  timer = window.setInterval(load, EVERY);
  document.addEventListener("visibilitychange", load);
}

function stop() {
  if (--users > 0) return;
  window.clearInterval(timer);
  document.removeEventListener("visibilitychange", load);
}

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

export function useLiveCount(on: boolean): number {
  useEffect(() => {
    if (!on) return;
    start();
    return stop;
  }, [on]);
  return useSyncExternalStore(subscribe, () => count, () => 0);
}
