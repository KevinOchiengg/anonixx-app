"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check } from "lucide-react";
import { api } from "@/lib/api";
import { askConfirm } from "@/lib/confirm";
import { useAdminRole } from "../AdminShell";
import BulkVideos, { isVideoFile } from "../BulkVideos";
import { allowRead, canWatchFolder, loadFolder, pickFolder, saveFolder, type DirHandle } from "@/lib/folderWatch";
import { captureCover } from "@/lib/coverFrame";
import { queueStreamDrop, waitForStreamDrop } from "@/lib/streamVideo";
import { BgUpload } from "@/lib/bgUpload";
import { uploadFile } from "@/lib/upload";
import { keepReadable } from "@/lib/localCopy";
import { showsAt, MAX_CLIP_SECONDS, type VideoEdit } from "@/lib/videoEdit";
import type { VoiceDraft } from "../../compose/VoiceRecorder";
import Camera from "./Camera";
import PickStep from "./PickStep";
import EditStep from "./EditStep";
import PhotoEdit from "./PhotoEdit";
import PostStep from "./PostStep";
import { renderVideo } from "./render";
import { openDraft, saveDraft } from "./drafts";
import { blank, locate, totalLength, uid, MAX_PHOTOS, MAX_PHOTO_MB, MAX_VIDEO_MB, PROMO_HOURS, type Format, type Media, type Step, type Studio as StudioState } from "./model";
import "../../../app/videooverlay.css";
import "../../../app/studio.css";

type Done = { id?: string; scheduledFor?: string; finishing?: boolean };

// Size and length of a picked file. Recordings from the camera report no length until seeked.
function probe(file: File, kind: "video" | "image"): Promise<{ duration: number; w: number; h: number; url: string }> {
  const url = URL.createObjectURL(file);
  return new Promise((ok) => {
    if (kind === "image") {
      const img = new Image();
      img.onload = () => ok({ duration: 0, w: img.naturalWidth, h: img.naturalHeight, url });
      img.onerror = () => ok({ duration: 0, w: 0, h: 0, url });
      img.src = url;
      return;
    }
    const v = document.createElement("video");
    v.preload = "metadata";
    v.muted = true;
    const done = () => ok({ duration: Number.isFinite(v.duration) ? v.duration : 0, w: v.videoWidth, h: v.videoHeight, url });
    v.onloadedmetadata = () => {
      if (Number.isFinite(v.duration)) return done();
      v.ontimeupdate = () => { v.ontimeupdate = null; done(); };
      v.currentTime = 1e7;
    };
    v.onerror = () => ok({ duration: 0, w: 0, h: 0, url });
    v.src = url;
  });
}

export default function Studio() {
  const { isSuper } = useAdminRole();
  const [s, setS] = useState<StudioState>(blank());
  const set = (fn: (x: StudioState) => StudioState) => setS(fn);
  const [step, setStep] = useState<Step>("pick");
  const [draftId, setDraftId] = useState<string | null>(null);
  const [voiceFile, setVoiceFile] = useState<VoiceDraft>(null);
  const [render, setRender] = useState(true);
  const [camera, setCamera] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [published, setPublished] = useState<Done | null>(null);
  const [schedRefresh, setSchedRefresh] = useState(0);
  const [copied, setCopied] = useState(false);
  const [topicNote, setTopicNote] = useState("");
  const [bestTimes, setBestTimes] = useState<{ at_utc: string }[]>([]);
  const [bulk, setBulk] = useState<File[] | null>(null);
  const [watchDir, setWatchDir] = useState<DirHandle | null>(null);
  const [savedDir, setSavedDir] = useState<DirHandle | null>(null);
  const [canWatch, setCanWatch] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const topic = new URLSearchParams(window.location.search).get("topic");
    if (topic?.trim()) setTopicNote(topic.trim().toLowerCase().slice(0, 30));
    const tz = -new Date().getTimezoneOffset();
    api<{ suggestions: { at_utc: string }[]; enough_data: boolean }>(`/admin/insights/best-times?days=28&tz=${tz}`)
      .then((r) => setBestTimes(r.enough_data ? r.suggestions.slice(0, 3) : []))
      .catch(() => {});
    if (canWatchFolder()) { setCanWatch(true); loadFolder().then((d) => { if (d) setSavedDir(d); }); }
  }, []);
  useEffect(() => { setSaved(false); }, [s]);
  useEffect(() => {
    if (step === "pick" || published) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [step, published]);

  const total = totalLength(s.clips);

  async function intake(list: File[]) {
    setError("");
    if (!list.length) return;
    const kind = s.format === "photo" ? "image" : "video";
    const files = list.filter((f) => (kind === "video" ? f.type.startsWith("video/") || isVideoFile(f) : f.type.startsWith("image/")));
    if (!files.length) return setError(kind === "video" ? "Those aren't videos." : "Those aren't photos.");
    const cap = kind === "video" ? MAX_VIDEO_MB : MAX_PHOTO_MB;
    const big = files.find((f) => f.size > cap * 1024 * 1024);
    if (big) return setError(`${big.name} is too big. Max ${cap}MB.`);
    const room = kind === "image" ? MAX_PHOTOS - s.photos.length : 10 - s.clips.length;
    if (room <= 0) return setError(kind === "image" ? "Only 9 photos fit in one drop." : "Up to 10 clips fit in one video.");
    if (files.length > room) setError(kind === "image" ? "Only 9 photos fit. Extras were skipped." : "Up to 10 clips fit. Extras were skipped.");
    setBusy(kind === "video" ? "Opening clips…" : "Opening photos…");
    const added: Media[] = [];
    try {
      for (const raw of files.slice(0, room)) {
        const f = await keepReadable(raw);
        const p = await probe(f, kind);
        if (kind === "video" && !p.duration) { setError(`${raw.name} can't play in this browser. An H.264 .mp4 is safest.`); continue; }
        added.push({ id: uid(), kind, url: p.url, file: f, duration: p.duration, w: p.w, h: p.h });
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
    if (!added.length) return;
    set((x) => ({
      ...x,
      media: [...x.media, ...added],
      clips: kind === "video" ? [...x.clips, ...added.map((m) => ({ id: uid(), media: m.id, start: 0, end: Math.min(m.duration, MAX_CLIP_SECONDS), speed: 1 }))] : x.clips,
      photos: kind === "image" ? [...x.photos, ...added.map((m) => m.id)] : x.photos,
    }));
    setStep("edit");
  }

  function chooseFormat(f: Format) {
    if (f === s.format) return;
    setS((x) => ({ ...blank(f), text: x.text, sound: x.sound }));
    setError("");
  }

  async function loadDraft(id: string) {
    setBusy("Opening draft…");
    try {
      const d = await openDraft(id);
      setS(d);
      setDraftId(id);
      setStep(d.format === "video" || d.format === "photo" ? "edit" : "post");
    } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  }

  async function keep() {
    setError("");
    try {
      const r = await saveDraft(s, draftId, setBusy);
      setDraftId(r.id);
      setS(r.state);
      setSaved(true);
    } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  }

  const opts = s.options.map((o) => o.trim()).filter(Boolean);
  const blocker =
    s.format === "video" ? (!s.clips.length ? "Add a clip." : total < 1 ? "The video must be at least a second long." : total > MAX_CLIP_SECONDS + 0.5 ? "Trim the video to 3 minutes or less." : "")
    : s.format === "photo" ? (s.photos.length ? "" : "Add a photo.")
    : s.format === "text" ? (s.text.trim() ? "" : "Write something to post.")
    : s.format === "voice" ? (voiceFile ? "" : "Add an audio file.")
    : !s.question.trim() ? "Ask a question." : opts.length < 2 ? "Add at least two options." : "";
  const laterBad = s.laterAt && new Date(s.laterAt).getTime() < Date.now() + 60000 ? "Pick a time at least a minute from now." : "";

  async function remoteOf(m: Media, label: string) {
    if (m.remote) return m.remote;
    if (!m.file) throw new Error("A file is missing. Add it again.");
    return uploadFile(m.file, m.kind === "video" ? "video" : "image", (p) => setBusy(`${label} ${p}%`));
  }

  async function publish() {
    const problem = blocker || laterBad;
    if (problem) return setError(problem);
    setError("");
    const at = s.laterAt ? new Date(s.laterAt).toISOString() : null;
    try {
      const layers = s.layers.filter((l) => l.text.trim()).map(({ id: _id, ...l }) => l);
      let media: Record<string, unknown> = {};
      let streamUid = "";
      let streamLen = 0;
      if (s.format === "video") {
        const loc = locate(s.clips, Math.min(s.coverAt, Math.max(0, total - 0.05)));
        if (render) {
          setBusy("Putting the video together… 0%");
          let file: File;
          try {
            file = await renderVideo({ clips: s.clips, media: s.media, filter: s.filter, volume: s.volume, layers, voice: s.voice }, (p) => setBusy(`Putting the video together… ${p}%`));
          } catch (e) {
            throw new Error(`Couldn't finish the video here (${(e as Error).message}). Turn off "Finish the video here" to post it as an edit.`);
          }
          const local = URL.createObjectURL(file);
          let cover_url: string | undefined;
          setBusy("Making the cover…");
          try { cover_url = await uploadFile(await captureCover(local, s.coverAt, []), "image"); } catch { /* the feed falls back to the video */ }
          URL.revokeObjectURL(local);
          const up = new BgUpload(file);
          const unsub = up.subscribe((st) => setBusy(`Uploading… ${st.pct}%`));
          let res;
          try { res = await up.wait(); } finally { unsub(); }
          if ("streamUid" in res) { streamUid = res.streamUid; streamLen = total; media = { media_type: "video", ...(cover_url ? { cover_url } : {}) }; }
          else media = { media_type: "video", media_url: res.url, ...(cover_url ? { cover_url } : {}) };
        } else {
          const urls = new Map<string, string>();
          const used = [...new Set(s.clips.map((c) => c.media))];
          for (let i = 0; i < used.length; i++) {
            const m = s.media.find((x) => x.id === used[i])!;
            urls.set(m.id, await remoteOf(m, `Uploading clip ${i + 1} of ${used.length}…`));
          }
          let voice: VideoEdit["voice"] = null;
          if (s.voice) {
            setBusy("Uploading the voiceover…");
            voice = { url: s.voice.remote || (await uploadFile(s.voice.file!, "voice")), volume: s.voice.volume };
          }
          const c0 = s.clips[0];
          const edit: VideoEdit = {
            start: c0.start, end: c0.end, overlays: layers, filter: s.filter, volume: s.volume, voice,
            ...(s.clips.length > 1 ? { clips: s.clips.map((c) => ({ url: urls.get(c.media)!, start: c.start, end: c.end, speed: c.speed })) } : { speed: c0.speed }),
          };
          let cover_url: string | undefined;
          setBusy("Making the cover…");
          try {
            const cm = s.media.find((x) => x.id === s.clips[loc.i].media)!;
            cover_url = await uploadFile(await captureCover(cm.url, loc.fileT, layers.filter((l) => showsAt(l, s.coverAt)), s.filter), "image");
          } catch { /* the feed falls back to the video */ }
          media = { media_type: "video", media_url: urls.get(c0.media), video_edit: edit, ...(cover_url ? { cover_url } : {}) };
        }
      } else if (s.format === "photo") {
        const out: string[] = [];
        for (let i = 0; i < s.photos.length; i++) out.push(await remoteOf(s.media.find((m) => m.id === s.photos[i])!, `Uploading photo ${i + 1} of ${s.photos.length}…`));
        media = out.length > 1 ? { images: out, ...(s.photoSeconds ? { images_auto: s.photoSeconds } : {}) } : { media_type: "image", media_url: out[0] };
      } else if (s.format === "voice" && voiceFile) {
        setBusy("Uploading audio…");
        media = { media_type: "voice", media_url: await uploadFile(voiceFile.blob, "voice"), duration_seconds: voiceFile.seconds, waveform_data: voiceFile.waveform };
      } else if (s.format === "poll") {
        media = { poll: { question: s.question.trim(), options: opts.slice(0, 4) } };
      }

      const body = {
        kind: "confession",
        confession: s.text.trim() || (s.format === "poll" ? s.question.trim() : undefined),
        font_style: "classic",
        ...(topicNote ? { tags: [topicNote] } : {}),
        sensitivity: s.mature ? "mature" : "general",
        publisher_opt_in: s.share,
        ...(s.format === "video" && s.guestPreview ? { guest_preview: true } : {}),
        ...(s.sound && s.format !== "voice" ? {
          sound_id: s.sound.id, sound_auto: s.sound.auto, sound_start: s.sound.start, sound_volume: s.sound.volume,
          sound_mute_original: s.format === "video" && !render && s.volume === 0,
        } : {}),
        ...(isSuper && s.promo ? { promo_kind: s.promo, promo_hours: s.promoHours } : {}),
        ...media,
      };

      setBusy(at ? "Scheduling…" : "Posting…");
      if (streamUid) {
        const job = await queueStreamDrop(body, streamUid, { start: 0, end: streamLen, overlays: [] }, at);
        if (at) setPublished({ scheduledFor: at });
        else {
          setBusy("Stream is finishing the video… this takes a minute or two.");
          const done = await waitForStreamDrop(job.id);
          if (done.status === "failed") throw new Error(done.error || "Stream couldn't process this video.");
          setPublished(done.drop_id ? { id: done.drop_id } : { finishing: true });
        }
      } else if (at) {
        await api("/admin/scheduled", { body: { publish_at: at, drop: body } });
        setPublished({ scheduledFor: at });
      } else {
        const r = await api<{ id?: string }>("/drops", { body });
        setPublished({ id: r.id });
      }
      setSchedRefresh((n) => n + 1);
      if (draftId) api(`/admin/studio/drafts/${draftId}`, { method: "DELETE" }).catch(() => {});
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  function reset() {
    s.media.forEach((m) => { if (m.url.startsWith("blob:")) URL.revokeObjectURL(m.url); });
    setS(blank(s.format));
    setStep("pick"); setDraftId(null); setVoiceFile(null); setPublished(null); setError(""); setCopied(false);
  }

  function back() {
    setError("");
    if (step === "post" && (s.format === "video" || s.format === "photo")) setStep("edit");
    else if (step !== "pick") confirmLeave().then((ok) => { if (ok) reset(); });
  }
  const hasWork = s.clips.length || s.photos.length || s.text.trim() || s.question.trim() || voiceFile;
  const confirmLeave = async () => !hasWork || askConfirm({
    title: "Leave this drop?",
    message: "Unsaved changes are lost. Save a draft to keep them.",
    confirmLabel: "Leave",
    cancelLabel: "Stay",
    tone: "danger",
    icon: "leave",
  });

  async function watchNew() {
    const d = await pickFolder();
    if (!d) return;
    await saveFolder(d);
    setSavedDir(d);
    setWatchDir(d);
  }
  async function watchSaved() {
    if (savedDir && (await allowRead(savedDir))) setWatchDir(savedDir);
    else setError("Couldn't open that folder. Choose it again.");
  }

  if (bulk) return <BulkVideos initial={bulk} onClose={() => setBulk(null)} />;
  if (watchDir) return <BulkVideos initial={[]} dir={watchDir} onClose={() => setWatchDir(null)} />;

  if (published) {
    const link = published.id ? `${window.location.origin}/drop/${published.id}` : "";
    const shareText = s.text.trim().slice(0, 100) || "someone said this on anonixx…";
    return (
      <div className="st-done">
        <span className="st-done-ic" aria-hidden><Check size={30} strokeWidth={2} /></span>
        {published.finishing ? (
          <><h2>Almost there.</h2><p>Stream is finishing the video. It posts as Anonixx the moment it&apos;s ready. Track it under Coming up.</p></>
        ) : published.scheduledFor ? (
          <><h2>It&apos;s queued.</h2><p>Goes live as Anonixx on {new Date(published.scheduledFor).toLocaleString(undefined, { weekday: "long", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}.</p></>
        ) : (
          <>
            <h2>It&apos;s live.</h2>
            <p>Posted as Anonixx{s.promo ? `, ${s.promo === "pin" ? "pinned" : "boosted"} for ${PROMO_HOURS.find(([h]) => h === s.promoHours)?.[1]}` : ""}. Now send it somewhere it can spread.</p>
            {link ? (
              <div className="st-share">
                <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Drop link" />
                <div className="st-drop-row">
                  <button type="button" className="st-btn" onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true)).catch(() => setError("Couldn't copy. Long-press the link instead."))}>{copied ? "Copied" : "Copy link"}</button>
                  <a className="st-btn" href={`https://wa.me/?text=${encodeURIComponent(`${shareText} ${link}`)}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>
                  <a className="st-btn" href={`https://x.com/intent/post?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(link)}`} target="_blank" rel="noopener noreferrer">X</a>
                  <a className="st-btn" href={`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(shareText)}`} target="_blank" rel="noopener noreferrer">Telegram</a>
                </div>
              </div>
            ) : null}
          </>
        )}
        <div className="st-drop-row">
          {published.id ? <Link href={`/drop/${published.id}`} className="st-btn primary">See it</Link> : <Link href="/" className="st-btn primary">View the feed</Link>}
          <button type="button" className="st-btn" onClick={reset}>Post another</button>
        </div>
      </div>
    );
  }

  const title = step === "pick" ? "Post a drop" : step === "edit" ? "Edit" : "Post";
  const nextLabel = step === "edit" ? "Next" : s.laterAt ? "Schedule" : "Post";

  return (
    <div className={`st st-${step}`}>
      <header className="st-top">
        {step !== "pick" ? <button type="button" className="st-round" onClick={back} aria-label="Back"><ArrowLeft size={20} strokeWidth={2} /></button> : null}
        <div className="st-title">
          <h2>{title}</h2>
          {step === "pick" ? <p>Free, no coins. Shows in the feed as Anonixx.</p> : null}
        </div>
        {step !== "pick" ? (
          <>
            <button type="button" className="st-btn ghost" disabled={!!busy} onClick={keep}>{saved ? "Saved" : "Save draft"}</button>
            <button type="button" className="st-btn primary" disabled={!!busy || (step === "post" && !!(blocker || laterBad))}
              onClick={() => (step === "edit" ? (blocker ? setError(blocker) : (setError(""), setStep("post"))) : publish())}>
              {busy && step === "post" ? "Working…" : nextLabel}
            </button>
          </>
        ) : null}
      </header>

      {error || busy ? <div className={`st-msg${error ? " bad" : ""}`} role={error ? "alert" : "status"}>{error || busy}</div> : null}

      <input
        ref={fileRef}
        type="file"
        hidden
        multiple
        accept={s.format === "photo" ? "image/*" : "video/*"}
        onChange={(e) => { intake(Array.from(e.target.files || [])); e.target.value = ""; }}
      />
      <input
        ref={folderRef}
        type="file"
        hidden
        multiple
        {...{ webkitdirectory: "" }}
        onChange={(e) => {
          const vids = Array.from(e.target.files || []).filter(isVideoFile);
          e.target.value = "";
          if (vids.length) setBulk(vids);
          else setError("No videos in that folder.");
        }}
      />

      {step === "pick" ? (
        <PickStep
          format={s.format}
          onFormat={chooseFormat}
          onFiles={intake}
          onBrowse={() => fileRef.current?.click()}
          onCamera={() => setCamera(true)}
          onStart={() => setStep("post")}
          onDraft={loadDraft}
          onFolder={() => folderRef.current?.click()}
          folderNote={canWatch ? (
            savedDir ? (
              <><button type="button" className="st-link" onClick={watchSaved}>Keep watching {savedDir.name}</button><button type="button" className="st-link" onClick={watchNew}>Watch another folder</button></>
            ) : <button type="button" className="st-link" onClick={watchNew}>Watch a folder and post new videos on their own</button>
          ) : null}
          schedRefresh={schedRefresh}
        />
      ) : step === "edit" ? (
        s.format === "photo"
          ? <PhotoEdit s={s} set={set} onAdd={() => fileRef.current?.click()} />
          : <EditStep s={s} set={set} onAddClips={() => fileRef.current?.click()} onError={setError} />
      ) : (
        <PostStep s={s} set={set} isSuper={isSuper} voiceFile={voiceFile} onVoiceFile={setVoiceFile} bestTimes={bestTimes} topicNote={topicNote} render={render} onRender={setRender} onError={setError} />
      )}

      {camera ? <Camera onClose={() => setCamera(false)} onDone={(files) => { setCamera(false); intake(files); }} /> : null}
    </div>
  );
}
