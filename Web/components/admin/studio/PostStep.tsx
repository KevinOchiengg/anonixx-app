"use client";
import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, Circle, Lock, Share2, X } from "lucide-react";
import { hasMarks, Marks, parseMarks } from "@/lib/captionMarks";
import { showsAt, fmtTime } from "@/lib/videoEdit";
import VideoOverlays from "../../VideoOverlays";
import AudioPicker from "../../compose/AudioPicker";
import type { VoiceDraft } from "../../compose/VoiceRecorder";
import { toLocalInput } from "../ScheduledDrops";
import SoundPanel from "./SoundPanel";
import PollPhotos from "./PollPhotos";
import OfferPanel, { type OfferMeta } from "./OfferPanel";
import AdPreview from "../AdPreview";
import { MAX_TEXT, PROMO_HOURS, clipLength, mediaOf, offerCta, type Studio } from "./model";
import type { Issue } from "./Studio";

type Props = {
  s: Studio;
  set: (fn: (s: Studio) => Studio) => void;
  isSuper: boolean;
  offerMeta: OfferMeta | null;
  voiceFile: VoiceDraft;
  onVoiceFile: (v: VoiceDraft) => void;
  bestTimes: { at_utc: string }[];
  topicNote: string;
  render: boolean;
  onRender: (v: boolean) => void;
  onError: (m: string) => void;
  issue: Issue | null;
};

const shortWhen = (v: string) =>
  new Date(v).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export default function PostStep({ s, set, isSuper, offerMeta, voiceFile, onVoiceFile, bestTimes, topicNote, render, onRender, onError, issue }: Props) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [picked, setPicked] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [preview, setPreview] = useState(false);
  const total = clipLength(s.clip);
  const coverAt = Math.min(s.coverAt, Math.max(0, total - 0.05));
  const coverMedia = s.format === "video" && s.clip ? mediaOf(s, s.clip.media) : null;
  const coverT = (s.clip?.start ?? 0) + coverAt;
  const firstPhoto = s.format === "photo" ? s.media.find((m) => m.id === s.photos[0]) : null;
  const later = !!s.laterAt;
  const pollMode = s.pollMode || "none";
  const put = <K extends keyof Studio>(k: K, v: Studio[K]) => set((x) => ({ ...x, [k]: v }));
  const err = (field: string) => (issue?.field === field ? <p className="st-err" role="alert">{issue.msg}</p> : null);

  useEffect(() => { if (issue?.field === "later") setSheet(true); }, [issue]);
  useEffect(() => {
    if (!sheet && !preview) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setSheet(false); setPreview(false); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sheet, preview]);

  const wrapSel = (mark: string) => {
    const el = box.current;
    if (!el) return;
    const { selectionStart: a, selectionEnd: b, value } = el;
    const chosen = value.slice(a, b) || "text";
    put("text", `${value.slice(0, a)}${mark}${chosen}${mark}${value.slice(b)}`.slice(0, MAX_TEXT));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + 1, a + 1 + chosen.length); });
  };
  const trackSel = () => {
    const el = box.current;
    setPicked(!!el && el.selectionEnd > el.selectionStart);
  };

  const words = s.text.trim();
  const canOffer = isSuper && (s.format === "video" || s.format === "photo");
  const offer = canOffer && s.offer.on;
  const hasSound = s.format === "text" || s.format === "poll";
  const summary = [
    `${offer ? "Starts" : "Posts"} ${later ? shortWhen(s.laterAt) : "now"}`,
    offer || s.format === "video" || s.format === "photo" ? null : s.mature ? "Mature" : "Not mature",
    hasSound ? (s.sound ? "Sound on" : "Sound off") : null,
    s.format === "video" ? (render ? "Text baked in" : "Text plays live") : null,
    s.promo ? (s.promo === "pin" ? "Pinned" : "Boosted") : null,
  ].filter(Boolean).join(" · ");

  return (
    <div className="st-compose">
      {canOffer ? (
        <div className="st-seg wide" role="group" aria-label="Post as">
          <button type="button" className={!offer ? "on" : ""} onClick={() => put("offer", { ...s.offer, on: false })}>Drop</button>
          <button type="button" className={offer ? "on" : ""} onClick={() => put("offer", { ...s.offer, on: true })}>Affiliate offer</button>
        </div>
      ) : null}
      {s.format === "voice" ? <div data-field="voice"><AudioPicker value={voiceFile} onChange={onVoiceFile} onError={onError} />{err("voice")}</div> : null}

      {s.format === "poll" ? (
        <div className="st-poll">
          <label className="st-label" data-field="question">
            <span>Question</span>
            <input type="text" maxLength={140} value={s.question} onChange={(e) => put("question", e.target.value)} placeholder="Ask something" aria-invalid={issue?.field === "question" || undefined} />
            {err("question")}
          </label>
          <PollPhotos mode={pollMode} pics={s.pollPics || []} names={s.options} issue={issue} onError={onError}
            onMode={(m) => set((x) => ({ ...x, pollMode: m, options: m === "none" ? x.options : x.options.slice(0, 2) }))}
            onPics={(p) => put("pollPics", p)}
            onName={(i, v) => set((x) => ({ ...x, options: x.options.map((o, j) => (j === i ? v : o)) }))} />
          {pollMode === "none" ? (
            <div className="st-opts" data-field="options">
              {s.options.map((o, i) => (
                <div className="st-opt-row" key={i}>
                  <span>{String.fromCharCode(65 + i)}</span>
                  <input type="text" maxLength={60} value={o} onChange={(e) => put("options", s.options.map((x, j) => (j === i ? e.target.value : x)))} placeholder={`Option ${i + 1}`} aria-label={`Option ${i + 1}`} />
                  {s.options.length > 2 ? <button type="button" className="st-mini" aria-label="Remove option" onClick={() => put("options", s.options.filter((_, j) => j !== i))}><X size={16} strokeWidth={2} /></button> : null}
                </div>
              ))}
              {s.options.length < 4 ? <button type="button" className="st-chip" onClick={() => put("options", [...s.options, ""])}>Add option</button> : null}
              {err("options")}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="st-compose-row">
        <button type="button" className="st-thumb" onClick={() => setPreview(true)} aria-label={s.format === "video" ? "Edit cover" : "Preview"}>
          {coverMedia ? (
            <video key={coverMedia.url} src={`${coverMedia.url}#t=${coverT.toFixed(2)}`} muted playsInline preload="auto"
              onLoadedData={(e) => { e.currentTarget.currentTime = coverT; }} />
          ) : firstPhoto ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={firstPhoto.url} alt="" />
          ) : (
            <p>{words || (s.format === "poll" ? s.question || "Your question" : "Your words")}</p>
          )}
          <span>{s.format === "video" ? "Edit cover" : "Preview"}</span>
        </button>
        <div className="st-caption" data-field="text">
          <div className="st-marks">
            {picked ? (
              <>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => wrapSel("*")} aria-label="Bold"><b>B</b></button>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => wrapSel("_")} aria-label="Italic"><i>I</i></button>
              </>
            ) : <small>{s.format === "poll" ? "A line under it (optional)" : "Caption"}</small>}
            <span className={MAX_TEXT - s.text.length <= 20 ? "warn" : ""}>{MAX_TEXT - s.text.length}</span>
          </div>
          <textarea ref={box} rows={s.format === "text" ? 7 : 4} maxLength={MAX_TEXT} value={s.text} onChange={(e) => put("text", e.target.value)} onSelect={trackSel} onBlur={() => setPicked(false)}
            placeholder={s.format === "text" ? "Say what people can't say out loud…" : s.format === "poll" ? "Say why it matters" : "Write a caption…"} aria-label="Caption"
            aria-invalid={issue?.field === "text" || undefined} />
          {err("text")}
          {!picked && words ? <small className="st-hint">Select words to make them bold or italic.</small> : null}
        </div>
      </div>

      {offer ? (
        <ul className="st-check" aria-label="Before it runs">
          {[
            [!!s.offer.shop.trim(), "Shop named"],
            [Number(s.offer.price) > 0, "Price shown"],
            [/^https:\/\/[^\s/]+\.[^\s]+$/.test(s.offer.link.trim()), "Link added (tap Test link)"],
            [!!words && words.length <= 120, "Short caption, under 120 characters"],
          ].map(([ok, label]) => (
            <li key={label as string} className={ok ? "ok" : ""}>{ok ? <Check aria-hidden /> : <Circle aria-hidden />}{label}</li>
          ))}
        </ul>
      ) : null}
      {offer && s.format === "photo" && s.photos.length > 1 ? <small className="st-hint">Offers show the first photo.</small> : null}

      {offer ? <div data-field="offer"><OfferPanel offer={s.offer} meta={offerMeta} onChange={(o) => put("offer", o)} />{err("offer")}</div> : null}

      {topicNote && !offer ? <p className="st-hint">People searched “{topicNote}” and found nothing. This drop will come up for it.</p> : null}

      {!offer && (s.format === "video" || s.format === "photo") ? (
        <div className="st-field st-field-wide" data-field="audience">
          <b>Who is this for?</b>
          <div className="st-seg wide" role="group" aria-label="Who is this for?">
            <button type="button" className={s.audience === "adult" ? "on" : ""} aria-pressed={s.audience === "adult"}
              onClick={() => set((x) => ({ ...x, audience: "adult", mature: true, share: false }))}>18+ only</button>
            <button type="button" className={s.audience === "all" ? "on" : ""} aria-pressed={s.audience === "all"}
              onClick={() => set((x) => ({ ...x, audience: "all", mature: false }))}>Safe for everyone</button>
          </div>
          {issue?.field === "audience" ? <p className="st-err" role="alert">{issue.msg}</p>
            : s.audience === "adult" ? <small className="st-hint">Hidden from Google, never sent to socials.</small> : null}
        </div>
      ) : null}

      {!offer ? (
        <label className={`st-card-toggle${s.mature ? " off" : ""}`}>
          <span className="ic" aria-hidden>{s.mature ? <Lock size={18} strokeWidth={2} /> : <Share2 size={18} strokeWidth={2} />}</span>
          <span className="txt">
            <b>Share to Anonixx socials</b>
            <small>{s.mature ? "18+ stays on Anonixx." : "Instagram, Facebook and X, a few at a time."}</small>
          </span>
          <input type="checkbox" role="switch" checked={s.share && !s.mature} disabled={s.mature} onChange={(e) => put("share", e.target.checked)} />
        </label>
      ) : null}

      <button type="button" className="st-summary" data-field="later" aria-haspopup="dialog" onClick={() => setSheet(true)}>
        <span><b>More settings</b><small>{summary}</small></span>
        <ChevronRight size={18} strokeWidth={2} aria-hidden />
      </button>
      {err("later")}

      {preview ? (
        <div className="st-sheet-back" onClick={() => setPreview(false)}>
          <section className="st-sheet st-preview" role="dialog" aria-modal="true" aria-label={s.format === "video" ? "Cover" : "Preview"} onClick={(e) => e.stopPropagation()}>
            <header>
              <h3>{s.format === "video" ? "Cover" : "Preview"}</h3>
              <button type="button" className="st-done-btn" onClick={() => setPreview(false)}>Done</button>
            </header>
            {offer ? (
              <AdPreview ad={{
                title: s.text, cta: offerCta(s.offer), media_url: coverMedia?.url || firstPhoto?.url || null,
                media_type: coverMedia ? "video" : "image", price: s.offer.price ? Number(s.offer.price) : null, currency: s.offer.currency,
              }} />
            ) : (
              <div className={`st-cover${s.format === "text" || s.format === "poll" || s.format === "voice" ? " card" : ""}`}>
                {coverMedia ? (
                  <>
                    <video key={coverMedia.url} src={`${coverMedia.url}#t=${coverT.toFixed(2)}`} muted playsInline preload="auto"
                      style={{ objectFit: coverMedia.w / coverMedia.h >= 0.7 ? "contain" : "cover" }}
                      onLoadedData={(e) => { e.currentTarget.currentTime = coverT; }} />
                    <VideoOverlays overlays={s.layers.filter((l) => showsAt(l, coverAt))} time={coverAt} />
                  </>
                ) : firstPhoto ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={firstPhoto.url} alt="" />
                ) : (
                  <p>{words ? (hasMarks(words) ? <Marks segs={parseMarks(words)} /> : words) : s.format === "poll" ? s.question || "Your question" : "Your words show up here."}</p>
                )}
              </div>
            )}
            {s.format === "video" ? (
              <label className="st-range">
                <span>Cover at {fmtTime(s.coverAt)}</span>
                <input type="range" min={0} max={Math.max(0, total - 0.1)} step={0.1} value={Math.min(s.coverAt, total)} onChange={(e) => put("coverAt", Number(e.target.value))} />
              </label>
            ) : null}
          </section>
        </div>
      ) : null}

      {sheet ? (
        <div className="st-sheet-back" onClick={() => setSheet(false)}>
          <section className="st-sheet" role="dialog" aria-modal="true" aria-label="More settings" onClick={(e) => e.stopPropagation()}>
            <header>
              <h3>More settings</h3>
              <button type="button" className="st-done-btn" onClick={() => setSheet(false)}>Done</button>
            </header>

            <div className="st-field">
              <b>{offer ? "Starts" : "When"}</b>
              <div className="st-seg wide" role="group" aria-label="When">
                <button type="button" className={!later ? "on" : ""} onClick={() => put("laterAt", "")}>Now</button>
                <button type="button" className={later ? "on" : ""} onClick={() => put("laterAt", s.laterAt || toLocalInput(new Date(Date.now() + 3600000)))}>Later</button>
              </div>
              {later ? <input type="datetime-local" value={s.laterAt} min={toLocalInput(new Date(Date.now() + 120000))} onChange={(e) => put("laterAt", e.target.value)} aria-label="Post at" /> : null}
              {later && bestTimes.length ? (
                <div className="st-chips" role="group" aria-label="Busy hours">
                  {bestTimes.map((b) => {
                    const at = new Date(b.at_utc);
                    return <button key={b.at_utc} type="button" onClick={() => put("laterAt", toLocalInput(at))}>{at.toLocaleDateString(undefined, { weekday: "short" })} {at.toLocaleTimeString(undefined, { hour: "numeric" })}</button>;
                  })}
                </div>
              ) : null}
              {err("later")}
            </div>

            <div className="st-toggles">
              {!offer && s.format !== "video" && s.format !== "photo" ? <Toggle label="Mature (18+)" hint="Hidden from Google. Never goes to socials." on={s.mature} set={(v) => set((x) => ({ ...x, mature: v, share: v ? false : x.share }))} /> : null}
              {!offer ? <Toggle label="Sensitive" hint="Blurred for everyone until tapped. For graphic or upsetting posts." on={!!s.sensitive} set={(v) => put("sensitive", v)} /> : null}
              {s.format === "video" && !offer ? <Toggle label="Guests see 9 seconds" hint="Then they sign up to watch the rest." on={s.guestPreview} set={(v) => put("guestPreview", v)} /> : null}
              {s.format === "video" ? <Toggle label="Bake text into the video" hint="Best for TikTok and Instagram. Takes longer to post." on={render} set={onRender} /> : null}
            </div>

            {hasSound ? (
              <div className="st-field st-field-wide">
                <b>Sound</b>
                <SoundPanel text={s.text} value={s.sound} onChange={(v) => put("sound", v)} />
              </div>
            ) : null}

            {isSuper && !offer ? (
              <div className="st-field">
                <b>Pin or boost</b>
                <div className="st-seg wide" role="group" aria-label="Promote">
                  {([["", "Off"], ["pin", "Pin to top"], ["boost", "Boost"]] as const).map(([k, l]) => <button key={k} type="button" className={s.promo === k ? "on" : ""} onClick={() => put("promo", k)}>{l}</button>)}
                </div>
                {s.promo ? (
                  <select value={s.promoHours} onChange={(e) => put("promoHours", Number(e.target.value))} aria-label="For how long">
                    {PROMO_HOURS.map(([h, l]) => <option key={h} value={h}>for {l}</option>)}
                  </select>
                ) : null}
              </div>
            ) : null}
          </section>
        </div>
      ) : null}
    </div>
  );
}

function Toggle({ label, hint, on, set }: { label: string; hint: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <label className="st-toggle">
      <span><b>{label}</b><small>{hint}</small></span>
      <input type="checkbox" role="switch" checked={on} onChange={(e) => set(e.target.checked)} />
    </label>
  );
}
