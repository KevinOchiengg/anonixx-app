"use client";
import { useEffect, useRef, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Lock } from "lucide-react";
import { answerAdult, useAdultAnswer } from "@/lib/adultAnswer";
import { useAuth } from "@/lib/auth";
import { Wordmark } from "./Wordmark";

const OPEN_TO_ALL = ["/terms", "/privacy"];

function Curtain({ id, w, h, folds, gap }: { id: string; w: number; h: number; folds: number; gap: number }) {
  const step = (w / 2 - gap) / folds;
  const sway = (i: number) => gap * 0.75 * (i / folds) ** 2;
  const fold = (i: number, x: (v: number) => number) => {
    const a = i * step, b = a + step + 1.5, sa = sway(i), sb = sway(i + 1);
    return `M${x(a)} 0H${x(b)}C${x(b + sb)} ${h * 0.35} ${x(b - sb * 0.6)} ${h * 0.7} ${x(b - sb * 1.5)} ${h}`
      + `H${x(a - sa * 1.5)}C${x(a - sa * 0.6)} ${h * 0.7} ${x(a + sa)} ${h * 0.35} ${x(a)} 0Z`;
  };
  const cloth = (
    <>
      <stop offset="0" stopColor="#0d121d" /><stop offset="0.55" stopColor="#232a3e" />
      <stop offset="0.86" stopColor="#39334a" /><stop offset="1" stopColor="#7a4148" />
    </>
  );
  return (
    <svg className={`aq-curtain ${id}`} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMin slice" aria-hidden>
      <defs>
        <linearGradient id={`${id}-l`}>{cloth}</linearGradient>
        <linearGradient id={`${id}-r`} x1="1" x2="0">{cloth}</linearGradient>
        <linearGradient id={`${id}-glow`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffb199" /><stop offset="1" stopColor="#FF634A" />
        </linearGradient>
        <linearGradient id={`${id}-fade`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0b0f18" stopOpacity="0.45" /><stop offset="0.3" stopColor="#0b0f18" stopOpacity="0" />
          <stop offset="0.6" stopColor="#0b0f18" stopOpacity="0.1" /><stop offset="1" stopColor="#0b0f18" />
        </linearGradient>
      </defs>
      <rect width={w} height={h} fill={`url(#${id}-glow)`} />
      {Array.from({ length: folds }, (_, i) => <path key={`l${i}`} d={fold(i, (v) => v)} fill={`url(#${id}-l)`} />)}
      {Array.from({ length: folds }, (_, i) => <path key={`r${i}`} d={fold(i, (v) => w - v)} fill={`url(#${id}-r)`} />)}
      <rect width={w} height={h} fill={`url(#${id}-fade)`} />
    </svg>
  );
}

/** Asked before a guest's first adults-only drop. It has to be answered: Escape doesn't close it. */
export default function AgeQuestion({ first }: { first: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    d?.focus();
    return () => d?.close();
  }, []);

  return (
    <dialog
      ref={ref} className="aq" tabIndex={-1} aria-labelledby="aq-title" aria-describedby="aq-why"
      onCancel={(e) => e.preventDefault()}
      onKeyDown={(e) => { if (e.key === "Escape") e.preventDefault(); }}
    >
      <Curtain id="aq-narrow" w={390} h={500} folds={5} gap={26} />
      <Curtain id="aq-wide" w={1280} h={844} folds={9} gap={60} />
      <span className="aq-logo"><Wordmark height={22} /></span>
      <div className="aq-box">
        <h2 id="aq-title">Are you 18 or older?</h2>
        <p id="aq-why">{first ? "This" : "The next"} drop is for adults only.</p>
        <button type="button" className="aq-btn on" onClick={() => answerAdult("yes")}>Yes, I&apos;m 18 or older</button>
        <button type="button" className="aq-btn" onClick={() => answerAdult("no")}>No, I&apos;m under 18</button>
        <small>By choosing yes, you agree to the <Link href="/terms">Terms</Link>.</small>
      </div>
    </dialog>
  );
}

/** Replaces the whole site for a guest who said they're under 18. */
export function AdultsOnlyWall({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const answer = useAdultAnswer();
  const path = usePathname();
  if (user || answer !== "no" || OPEN_TO_ALL.includes(path)) return children;
  return (
    <main className="aq-wall">
      <span className="aq-logo"><Wordmark height={22} /></span>
      <span className="aq-lock"><Lock size={36} strokeWidth={2} aria-hidden /></span>
      <h1>Anonixx is for<br />adults only.</h1>
      <p>Come back when you&apos;re 18.</p>
    </main>
  );
}
