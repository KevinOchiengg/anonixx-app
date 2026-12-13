"use client";
import { useRef } from "react";
import { X } from "lucide-react";
import { hasMarks, Marks, parseMarks } from "@/lib/captionMarks";
import { showsAt, fmtTime } from "@/lib/videoEdit";
import VideoOverlays from "../../VideoOverlays";
import AudioPicker from "../../compose/AudioPicker";
import type { VoiceDraft } from "../../compose/VoiceRecorder";
import { toLocalInput } from "../ScheduledDrops";
import SoundPanel from "./SoundPanel";
import PollPhotos from "./PollPhotos";
import OfferPanel, { type OfferMeta } from "./OfferPanel";
import { MAX_TEXT, PROMO_HOURS, clipLength, mediaOf, type Studio } from "./model";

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
};

export default function PostStep({ s, set, isSuper, offerMeta, voiceFile, onVoiceFile, bestTimes, topicNote, render, onRender, onError }: Props) {
  const box = useRef<HTMLTextAreaElement>(null);
  const total = clipLength(s.clip);
  const coverAt = Math.min(s.coverAt, Math.max(0, total - 0.05));
  const coverMedia = s.format === "video" && s.clip ? mediaOf(s, s.clip.media) : null;
  const coverT = (s.clip?.start ?? 0) + coverAt;
  const firstPhoto = s.format === "photo" ? s.media.find((m) => m.id === s.photos[0]) : null;
  const later = !!s.laterAt;
  const picPoll = s.format === "poll" && !!s.pollMode && s.pollMode !== "none";
  const put = <K extends keyof Studio>(k: K, v: Studio[K]) => set((x) => ({ ...x, [k]: v }));

  const wrapSel = (mark: string) => {
    const el = box.current;
    if (!el) return;
    const { selectionStart: a, selectionEnd: b, value } = el;
    const picked = value.slice(a, b) || "text";
    put("text", `${value.slice(0, a)}${mark}${picked}${mark}${value.slice(b)}`.slice(0, MAX_TEXT));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + 1, a + 1 + picked.length); });
  };

  const words = s.text.trim();
  const canOffer = isSuper && (s.format === "video" || s.format === "photo");
  const offer = canOffer && s.offer.on;
  return (
    <div className="st-post">
      <aside className="st-post-side">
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
        {s.format === "video" ? (
          <label className="st-range">
            <span>Cover at {fmtTime(s.coverAt)}</span>
            <input type="range" min={0} max={Math.max(0, total - 0.1)} step={0.1} value={Math.min(s.coverAt, total)} onChange={(e) => put("coverAt", Number(e.target.value))} />
          </label>
        ) : null}
      </aside>

      <div className="st-post-main">
        {canOffer ? (
          <div className="st-field">
            <b>Post as</b>
            <div className="st-seg" role="group" aria-label="Post as">
              <button type="button" className={!offer ? "on" : ""} onClick={() => put("offer", { ...s.offer, on: false })}>Drop</button>
              <button type="button" className={offer ? "on" : ""} onClick={() => put("offer", { ...s.offer, on: true })}>Affiliate offer</button>
            </div>
            {offer && s.format === "photo" && s.photos.length > 1 ? <small className="st-hint">Offers show the first photo.</small> : null}
          </div>
        ) : null}

        {offer ? <OfferPanel offer={s.offer} meta={offerMeta} onChange={(o) => put("offer", o)} /> : null}

        {topicNote && !offer ? <p className="st-hint">People searched “{topicNote}” and found nothing. This drop will come up for it.</p> : null}

        {s.format === "voice" ? <AudioPicker value={voiceFile} onChange={onVoiceFile} onError={onError} /> : null}

        {s.format === "poll" ? (
          <div className="st-poll">
            <input type="text" maxLength={140} value={s.question} onChange={(e) => put("question", e.target.value)} placeholder="Ask something" aria-label="Question" />
            {s.options.map((o, i) => (
              <div className="st-opt-row" key={i}>
                <span>{String.fromCharCode(65 + i)}</span>
                <input type="text" maxLength={60} value={o} onChange={(e) => put("options", s.options.map((x, j) => (j === i ? e.target.value : x)))} placeholder={picPoll ? (i ? "Right side" : "Left side") : `Option ${i + 1}`} aria-label={`Option ${i + 1}`} />
                {s.options.length > 2 ? <button type="button" className="st-mini" aria-label="Remove option" onClick={() => put("options", s.options.filter((_, j) => j !== i))}><X size={16} strokeWidth={2} /></button> : null}
              </div>
            ))}
            {s.options.length < 4 && !picPoll ? <button type="button" className="st-chip" onClick={() => put("options", [...s.options, ""])}>Add option</button> : null}
          </div>
        ) : null}

        {s.format === "poll" ? (
          <PollPhotos mode={s.pollMode || "none"} pics={s.pollPics || []} labels={s.options} onError={onError}
            onMode={(m) => set((x) => ({ ...x, pollMode: m, options: m === "none" ? x.options : x.options.slice(0, 2) }))}
            onPics={(p) => put("pollPics", p)} />
        ) : null}

        <div className="st-caption">
          <div className="st-marks">
            <button type="button" onClick={() => wrapSel("*")} aria-label="Bold"><b>B</b></button>
            <button type="button" onClick={() => wrapSel("_")} aria-label="Italic"><i>I</i></button>
            <span className={MAX_TEXT - s.text.length <= 20 ? "warn" : ""}>{MAX_TEXT - s.text.length}</span>
          </div>
          <textarea ref={box} rows={s.format === "text" ? 7 : 4} maxLength={MAX_TEXT} value={s.text} onChange={(e) => put("text", e.target.value)}
            placeholder={s.format === "text" ? "Say what people can't say out loud…" : s.format === "poll" ? "A line under it (optional)" : "Write a caption…"} aria-label="Caption" />
        </div>

        {s.format === "text" || s.format === "poll" ? (
          <details className="st-more" open={!!s.sound}>
            <summary>Sound</summary>
            <SoundPanel text={s.text} value={s.sound} onChange={(v) => put("sound", v)} />
          </details>
        ) : null}

        <div className="st-toggles">
          {!offer ? <Toggle label="Share to Anonixx socials" hint="Eligible for our official accounts." on={s.share} set={(v) => put("share", v)} /> : null}
          {!offer ? <Toggle label="Mature" hint="Blurred until the viewer taps." on={s.mature} set={(v) => put("mature", v)} /> : null}
          {s.format === "video" && !offer ? <Toggle label="Guests watch 9 seconds" hint="Then they sign up to keep watching." on={s.guestPreview} set={(v) => put("guestPreview", v)} /> : null}
          {s.format === "video" ? <Toggle label="Finish the video here" hint="Best for socials. Off posts faster and plays the edit live." on={render} set={onRender} /> : null}
        </div>

        {isSuper && !offer ? (
          <div className="st-field">
            <b>Pin or boost</b>
            <div className="st-seg" role="group" aria-label="Promote">
              {([["", "Off"], ["pin", "Pin to top"], ["boost", "Boost"]] as const).map(([k, l]) => <button key={k} type="button" className={s.promo === k ? "on" : ""} onClick={() => put("promo", k)}>{l}</button>)}
            </div>
            {s.promo ? (
              <select value={s.promoHours} onChange={(e) => put("promoHours", Number(e.target.value))} aria-label="For how long">
                {PROMO_HOURS.map(([h, l]) => <option key={h} value={h}>for {l}</option>)}
              </select>
            ) : null}
          </div>
        ) : null}

        <div className="st-field">
          <b>{offer ? "Starts" : "When"}</b>
          <div className="st-seg" role="group" aria-label="When">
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
        </div>
      </div>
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
