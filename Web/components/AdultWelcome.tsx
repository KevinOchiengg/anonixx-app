"use client";
import { useEffect } from "react";
import Link from "next/link";
import { answerAdult } from "@/lib/adultAnswer";

/** Guests, every few drops (Feed decides when): the 18+ heads up that leads to sign-up.
 * Only "I'm 18+" counts as an age answer; Not now keeps browsing as a guest. */
export default function AdultWelcome({ open, next, onJoin, onClose }: { open: boolean; next: string; onJoin: () => void; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [open]);

  if (!open) return null;

  return (
    <div className="aw" role="dialog" aria-modal="true" aria-labelledby="aw-title">
      <div className="aw-box">
        <p className="aw-kicker">Heads up!</p>
        <h2 id="aw-title">Grown-ups only</h2>
        <span className="aw-pill">100% anonymous</span>
        <p className="aw-copy">
          No names, no faces, no small talk. People here say exactly what they want, and{" "}
          <em>nobody knows it&apos;s them</em>.
        </p>
        <button type="button" className="aw-enter on" onClick={() => { answerAdult("yes"); onJoin(); }} autoFocus>I&apos;m 18+, join for free</button>
        <Link href={`/login?next=${encodeURIComponent(next)}`} className="aw-enter">Sign in</Link>
        <button type="button" className="aw-later" onClick={onClose}>Not now</button>
        <p className="aw-fine">
          By joining you confirm you&apos;re 18 or older and agree to the <Link href="/terms">Terms</Link>.
        </p>
      </div>
    </div>
  );
}
