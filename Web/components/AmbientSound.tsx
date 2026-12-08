"use client";
import { useEffect, useRef } from "react";

const LEVEL = 0.28;
const STEP_MS = 50;
const FADE_MS = 700;

// A quiet looping track for one text slide. Fades in while the slide is on screen
// and out when it leaves, so scrolling crossfades into the next slide's track.
// `start` skips into the track, `volume` (0–1, set in the studio) replaces the quiet default.
export default function AmbientSound({ src, play, start = 0, volume }: { src: string; play: boolean; start?: number; volume?: number }) {
  const level = volume == null ? LEVEL : Math.min(1, Math.max(0, volume)) * 0.6;
  const el = useRef<HTMLAudioElement | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const a = new Audio();
    a.loop = true;
    a.preload = "none";
    a.volume = 0;
    a.src = src;
    if (start > 0) {
      a.addEventListener("loadedmetadata", () => { a.currentTime = start; }, { once: true });
      a.addEventListener("timeupdate", () => { if (a.currentTime < start - 0.5) a.currentTime = start; });
    }
    el.current = a;
    return () => {
      if (timer.current) clearInterval(timer.current);
      a.pause();
      a.removeAttribute("src");
      a.load();
      el.current = null;
    };
  }, [src, start]);

  useEffect(() => {
    const a = el.current;
    if (!a) return;
    if (timer.current) clearInterval(timer.current);
    const delta = (Math.max(level, 0.01) / FADE_MS) * STEP_MS;
    if (play) {
      a.play().catch(() => {});
      timer.current = setInterval(() => {
        a.volume = Math.min(level, a.volume + delta);
        if (a.volume >= level && timer.current) clearInterval(timer.current);
      }, STEP_MS);
    } else if (!a.paused) {
      timer.current = setInterval(() => {
        a.volume = Math.max(0, a.volume - delta);
        if (a.volume <= 0) {
          a.pause();
          if (timer.current) clearInterval(timer.current);
        }
      }, STEP_MS);
    }
  }, [play, src, level]);

  return null;
}
