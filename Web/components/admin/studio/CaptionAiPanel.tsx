"use client";
import { useState } from "react";
import { RefreshCw, Sparkles, X } from "lucide-react";
import { STYLE_LABEL, TONES, captionText, pickFrom, words, type AiPick, type CaptionAnalysis } from "@/lib/captionAi";

type Props = {
  run: (tones: string[], regenerate: boolean) => Promise<CaptionAnalysis>;
  pick: AiPick | null;
  onPick: (p: AiPick | null, text?: string) => void;
};

/** Post Studio, video and photo posts: AI reads the media and offers captions, plus a verified offer when one fits. */
export default function CaptionAiPanel({ run, pick, onPick }: Props) {
  const [tones, setTones] = useState<string[]>(["playful", "flirty"]);
  const [res, setRes] = useState<CaptionAnalysis | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function go(regenerate: boolean) {
    setBusy(true);
    setError("");
    try { setRes(await run(tones, regenerate)); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const toggle = (t: string) => setTones((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : cur.length < 3 ? [...cur, t] : cur));

  return (
    <div className="st-field st-ai">
      <b><Sparkles size={16} strokeWidth={2} aria-hidden /> AI captions</b>
      <div className="st-chips" role="group" aria-label="Tone, up to three">
        {TONES.map((t) => <button key={t} type="button" className={tones.includes(t) ? "on" : ""} onClick={() => toggle(t)}>{t}</button>)}
      </div>
      <button type="button" className="st-btn primary" disabled={busy || !tones.length} onClick={() => go(!!res)}>
        {res ? <><RefreshCw size={16} strokeWidth={2} aria-hidden /> {busy ? "Writing…" : "Try again"}</> : busy ? "Looking at it…" : "Write captions"}
      </button>
      {error ? <p className="st-ai-err">{error}</p> : null}

      {res?.scene ? (
        <p className="st-ai-read">
          {res.scene.summary} <span className="st-ai-emo">{words(res.primary_emotion)}{res.secondary_emotions.length ? ` · ${res.secondary_emotions.map(words).join(", ")}` : ""}</span>
          {res.uncertain.length ? <><br /><i>Not sure: {res.uncertain.join("; ")}</i></> : null}
        </p>
      ) : null}

      {res?.status === "needs_review" ? <p className="st-ai-warn">Someone in this post may be under 18. Check it before posting. No captions were written.</p> : null}
      {res?.status === "explicit" ? (
        <div className="st-ai-warn">
          Explicit post: AI captions are off for these.
          {res.bank_caption ? <><br />From the caption bank: “{res.bank_caption}” <button type="button" className="st-chip" onClick={() => onPick(null, res.bank_caption!)}>Use</button></> : null}
        </div>
      ) : null}
      {res?.status === "empty" ? <p className="st-ai-warn">Nothing usable came back. Try other tones or write it yourself.</p> : null}

      {res?.captions.length ? (
        <ul className="st-ai-list">
          {res.captions.map((c, i) => {
            const p = pickFrom(res, c);
            const on = pick?.analysisId === res.id && pick.text === p.text;
            return (
              <li key={i} className={on ? "on" : ""}>
                <span className="st-ai-tag">{STYLE_LABEL[c.style]}{c.style === "commercial" && res.offer_title ? ` · ${res.offer_title}` : ""}</span>
                <p>{captionText(c)}</p>
                {c.disclosure ? <small>{c.disclosure}</small> : null}
                <button type="button" className={`st-btn${on ? " primary" : ""}`} onClick={() => onPick(p, p.text)}>{on ? "Using this" : "Use"}</button>
              </li>
            );
          })}
        </ul>
      ) : null}

      {pick?.offerId ? (
        <p className="st-ai-offer">
          Offer attached: {pick.offerName}. A labelled link and the disclosure show on the post.
          <button type="button" className="st-mini" aria-label="Remove the offer" onClick={() => onPick({ ...pick, offerId: null, offerName: null })}><X size={16} strokeWidth={2} /></button>
        </p>
      ) : null}
    </div>
  );
}
