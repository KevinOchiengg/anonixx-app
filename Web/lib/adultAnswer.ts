"use client";
/** A guest's own answer to "Are you 18 or older?", kept on this device. App twin: Frontend/src/utils/adultAnswer.js. */
import { useSyncExternalStore } from "react";
import type { Post } from "./api";

export type AdultAnswer = "yes" | "no" | null;

const KEY = "anonixx.adult.v1";
const listeners = new Set<() => void>();
let memory: AdultAnswer = null; // fallback when storage is blocked

function read(): AdultAnswer {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === "yes" || saved === "no" ? saved : memory;
  } catch {
    return memory;
  }
}

export function answerAdult(answer: "yes" | "no") {
  memory = answer;
  try { localStorage.setItem(KEY, answer); } catch { /* memory holds it this visit */ }
  listeners.forEach((l) => l());
}

export function useAdultAnswer(): AdultAnswer {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    read,
    () => null,
  );
}

export const isAdultDrop = (p: Pick<Post, "kind" | "sensitivity">) => p.sensitivity === "mature" || p.kind === "hookup";
