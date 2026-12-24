"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, FileText, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import Sheet from "../../Sheet";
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
import PickStep from "./PickStep";
import EditStep from "./EditStep";
import PhotoEdit from "./PhotoEdit";
import PostStep from "./PostStep";
import { renderVideo } from "./render";
import { openDraft, saveDraft } from "./drafts";
import { blank, clipLength, mediaOf, offerCta, uid, MAX_PHOTOS, MAX_PHOTO_MB, MAX_VIDEO_MB, PROMO_HOURS, type Format, type Media, type Step, type Studio as StudioState } from "./model";
import type { OfferMeta } from "./OfferPanel";
import "../../../app/videooverlay.css";
import "../../../app/studio.css";

type EarlyUpload = { pct: number; done: Promise<string>; watch?: (pct: number) => void };

type Done = { id?: string; scheduledFor?: string; finishing?: boolean; offer?: boolean };
export type Issue = { field: string; msg: string };

// Size and length of a picked file. Some recordings report no length until seeked.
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
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [note, setNote] = useState("");
  const clean = useRef<StudioState | null>(null);
  const [published, setPublished] = useState<Done | null>(null);
  const [showIssues, setShowIssues] = useState(false);
  const [schedRefresh, setSchedRefresh] = useState(0);
  const [copied, setCopied] = useState(false);
  const [topicNote, setTopicNote] = useState("");
  const [bestTimes, setBestTimes] = useState<{ at_utc: string }[]>([]);
  const [bulk, setBulk] = useState<File[] | null>(null);
  const [watchDir, setWatchDir] = useState<DirHandle | null>(null);
  const [savedDir, setSavedDir] = useState<DirHandle | null>(null);
  const [canWatch, setCanWatch] = useState(false);
  const [offerMeta, setOfferMeta] = useState<OfferMeta | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const early = useRef(new Map<string, EarlyUpload>());
  const folderRef = useRef<HTMLInputElement>(null);
  const folderOpen = useRef(false);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("ad") === "1") setS((x) => ({ ...x, offer: { ...x.offer, on: true } }));
    const topic = q.get("topic");
    if (topic?.trim()) setTopicNote(topic.trim().toLowerCase().slice(0, 30));
    const tz = -new Date().getTimezoneOffset();
    api<{ suggestions: { at_utc: string }[]; enough_data: boolean }>(`/admin/insights/best-times?days=28&tz=${tz}`)
      .then((r) => setBestTimes(r.enough_data ? r.suggestions.slice(0, 3) : []))
      .catch(() => {});
    if (canWatchFolder()) { setCanWatch(true); loadFolder().then((d) => { if (d) setSavedDir(d); }); }
  }, []);
  useEffect(() => {
    if (isSuper) api<OfferMeta>("/ads/admin/interests").then(setOfferMeta).catch(() => {});
  }, [isSuper]);
  useEffect(() => { setSaved(false); }, [s]);
  useEffect(() => {
    if (step === "pick" || published) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [step, published]);

  const total = clipLength(s.clip);

  async function intake(list: File[], as: Format = s.format) {
    setError("");
    if (!list.length) return;
    const kind = as === "photo" ? "image" : "video";
    const files = list.filter((f) => (kind === "video" ? f.type.startsWith("video/") || isVideoFile(f) : f.type.startsWith("image/")));
    if (!files.length) return setError(kind === "video" ? "Those aren't videos." : "Those aren't photos.");
    const cap = kind === "video" ? MAX_VIDEO_MB : MAX_PHOTO_MB;
    const big = files.find((f) => f.size > cap * 1024 * 1024);
    if (big) return setError(`${big.name} is too big. Max ${cap}MB.`);
    const room = kind === "image" ? MAX_PHOTOS - s.photos.length : 1;
    if (room <= 0) return setError("Only 9 photos fit in one drop.");
    if (files.length > room) setError(kind === "image" ? "Only 9 photos fit. Extras were skipped." : "One video per drop. To post many, use \"Post every video in a folder\".");
    setBusy(kind === "video" ? "Opening the video…" : "Opening photos…");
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
      media: kind === "video" ? added : [...x.media, ...added],
      clip: kind === "video" ? { media: added[0].id, start: 0, end: Math.min(added[0].duration, MAX_CLIP_SECONDS) } : x.clip,
      layers: kind === "video" ? [] : x.layers,
      photos: kind === "image" ? [...x.photos, ...added.map((m) => m.id)] : x.photos,
      ...(x.audience ? {} : { audience: "adult" as const, mature: true, share: false }),
    }));
    setStep("edit");
  }

  function chooseFormat(f: Format) {
    if (f === s.format) return;
    setS((x) => ({ ...blank(f), text: x.text, sound: x.sound }));
    setError("");
  }

  function pickFormat(f: Format) {
    chooseFormat(f);
    if (f !== "video" && f !== "photo") return setStep("post");
    const el = fileRef.current;
    if (!el) return;
    el.accept = f === "photo" ? "image/*" : "video/*";
    el.multiple = f === "photo";
    el.click();
  }

  function dropFiles(list: File[]) {
    const as: Format = list.length && list.every((f) => f.type.startsWith("image/")) ? "photo" : "video";
    chooseFormat(as);
    void intake(list, as);
  }

  async function loadDraft(id: string) {
    setBusy("Opening draft…");
    try {
      const d = await openDraft(id);
      setS(d);
      clean.current = d;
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
      clean.current = r.state;
      setSaved(true);
      return true;
    } catch (e) { setError((e as Error).message); return false; } finally { setBusy(""); }
  }

  async function saveAndLeave() {
    const ok = await keep();
    setLeaving(false);
    if (ok) { reset(); setNote("Saved to drafts."); }
  }

  const opts = s.options.map((o) => o.trim()).filter(Boolean);
  const pollMode = s.pollMode || "none";
  const pollPics = pollMode === "none" ? [] : (s.pollPics || []).filter(Boolean).slice(0, pollMode === "two" ? 2 : 1);
  const picNames = s.options.slice(0, 2).map((o) => o.trim());
  const blocker =
    s.format === "video" ? (!s.clip ? "Add a video." : total < 1 ? "The video must be at least a second long." : total > MAX_CLIP_SECONDS + 0.5 ? "Trim the video to 3 minutes or less." : "")
    : s.format === "photo" ? (s.photos.length ? "" : "Add a photo.")
    : "";
  const pollIssue: Issue | null = s.format !== "poll" ? null
    : !s.question.trim() ? { field: "question", msg: "Ask a question." }
    : pollMode === "two" && pollPics.length < 2 ? { field: "pics", msg: "Add both photos." }
    : pollMode === "one" && !pollPics.length ? { field: "pics", msg: "Add the photo." }
    : pollMode !== "none" && !picNames[0] ? { field: "name0", msg: "Name the left side so votes make sense." }
    : pollMode !== "none" && !picNames[1] ? { field: "name1", msg: "Name the right side so votes make sense." }
    : opts.length < 2 ? { field: "options", msg: "Add at least two options." }
    : null;
  const laterBad = s.laterAt && new Date(s.laterAt).getTime() < Date.now() + 60000 ? "Pick a time at least a minute from now." : "";
  const isOffer = isSuper && s.offer.on && (s.format === "video" || s.format === "photo");
  const offerBad = !isOffer ? ""
    : !s.offer.shop.trim() ? "Add the shop's name."
    : !/^https:\/\/[^\s/]+\.[^\s]+$/.test(s.offer.link.trim()) ? "Paste the full https:// link from the affiliate program."
    : !s.text.trim() ? "Write a caption for the offer."
    : s.offer.until && new Date(s.offer.until).getTime() <= (s.laterAt ? new Date(s.laterAt).getTime() : Date.now()) ? "The end has to come after the start."
    : "";

  // Posting the picked video as an edit: it uploads while the trim and caption are done. App twin: startVideoUpload.
  useEffect(() => {
    if (render || s.format !== "video" || !s.clip) return;
    const m = s.media.find((x) => x.id === s.clip!.media);
    if (!m?.file || m.remote || early.current.has(m.id)) return;
    const job: EarlyUpload = { pct: 0, done: Promise.resolve("") };
    job.done = uploadFile(m.file, "video", (p) => { job.pct = p; job.watch?.(p); });
    job.done.catch(() => {});
    early.current.set(m.id, job);
  }, [render, s.format, s.clip, s.media]);

  async function remoteOf(m: Media, label: string) {
    if (m.remote) return m.remote;
    const job = early.current.get(m.id);
    if (job) {
      job.watch = (p) => setBusy(`${label} ${p}%`);
      setBusy(`${label} ${job.pct}%`);
      try { return await job.done; } catch { early.current.delete(m.id); } finally { job.watch = undefined; }
    }
    if (!m.file) throw new Error("A file is missing. Add it again.");
    return uploadFile(m.file, m.kind === "video" ? "video" : "image", (p) => setBusy(`${label} ${p}%`));
  }

  async function publishOffer(at: string | null) {
    const layers = s.layers.filter((l) => l.text.trim()).map(({ id: _id, ...l }) => l);
    let media: Record<string, unknown>;
    if (s.format === "video") {
      const clip = s.clip!;
      const source = mediaOf(s, clip.media)!;
      const coverAt = Math.min(s.coverAt, Math.max(0, total - 0.05));
      if (render) {
        setBusy("Putting the video together… 0%");
        const file = await renderVideo({ clip, media: source, volume: s.volume, layers }, (p) => setBusy(`Putting the video together… ${p}%`));
        const local = URL.createObjectURL(file);
        let cover_url: string | undefined;
        setBusy("Making the cover…");
        try { cover_url = await uploadFile(await captureCover(local, coverAt, []), "image"); } catch { /* the ad falls back to the video */ }
        URL.revokeObjectURL(local);
        media = { media_type: "video", media_url: await uploadFile(file, "video", (p) => setBusy(`Uploading… ${p}%`)), ...(cover_url ? { cover_url } : {}) };
      } else {
        const url = await remoteOf(source, "Uploading the video…");
        let cover_url: string | undefined;
        setBusy("Making the cover…");
        try {
          cover_url = await uploadFile(await captureCover(source.url, clip.start + coverAt, layers.filter((l) => showsAt(l, coverAt))), "image");
        } catch { /* the ad falls back to the video */ }
        media = { media_type: "video", media_url: url, video_edit: { start: clip.start, end: clip.end, overlays: layers, volume: s.volume }, ...(cover_url ? { cover_url } : {}) };
      }
    } else {
      media = { media_type: "image", media_url: await remoteOf(s.media.find((m) => m.id === s.photos[0])!, "Uploading the photo…") };
    }
    const o = s.offer;
    setBusy(at ? "Scheduling…" : "Starting the offer…");
    await api("/ads/admin", {
      body: {
        ad_type: "affiliate", title: s.text.trim(), link_url: o.link.trim(), cta: offerCta(o), shop: o.shop.trim(),
        price: Number(o.price) > 0 ? Number(o.price) : null,
        adult: o.adult, interests: o.interests, currency: o.currency,
        commission_pct: o.commission.trim() ? Number(o.commission) : null,
        starts_at: at, ends_at: o.until ? new Date(o.until).toISOString() : null,
        ...(s.sound ? {
          sound_id: s.sound.id, sound_start: s.sound.start, sound_volume: s.sound.volume,
          sound_mute_original: s.format === "video" && !render && s.volume === 0,
        } : {}),
        ...media,
      },
    });
    setPublished({ offer: true, ...(at ? { scheduledFor: at } : {}) });
  }

  const needsAudience = (s.format === "video" || s.format === "photo") && !isOffer && !s.audience;
  const issue: Issue | null = blocker ? { field: "media", msg: blocker }
    : needsAudience ? { field: "audience", msg: "Choose who this is for: safe for everyone, or 18+." }
    : s.format === "text" && !s.text.trim() ? { field: "text", msg: "Write something to post." }
    : s.format === "voice" && !voiceFile ? { field: "voice", msg: "Add an audio file." }
    : pollIssue
    || (offerBad ? { field: "offer", msg: offerBad } : laterBad ? { field: "later", msg: laterBad } : null);

  async function publish() {
    if (issue) {
      setError(issue.msg);
      setShowIssues(true);
      const el = document.querySelector<HTMLElement>(`[data-field="${issue.field}"]`);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
      el?.querySelector<HTMLElement>("input:not([type=file]), textarea")?.focus({ preventScroll: true });
      return;
    }
    setError("");
    const at = s.laterAt ? new Date(s.laterAt).toISOString() : null;
    if (isOffer) {
      try {
        await publishOffer(at);
        if (draftId) api(`/admin/studio/drafts/${draftId}`, { method: "DELETE" }).catch(() => {});
      } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
      return;
    }
    try {
      const layers = s.layers.filter((l) => l.text.trim()).map(({ id: _id, ...l }) => l);
      let media: Record<string, unknown> = {};
      let streamUid = "";
      let streamLen = 0;
      if (s.format === "video") {
        const clip = s.clip!;
        const source = mediaOf(s, clip.media)!;
        const coverAt = Math.min(s.coverAt, Math.max(0, total - 0.05));
        if (render) {
          setBusy("Putting the video together… 0%");
          let file: File;
          try {
            file = await renderVideo({ clip, media: source, volume: s.volume, layers }, (p) => setBusy(`Putting the video together… ${p}%`));
          } catch (e) {
            throw new Error(`Couldn't finish the video here (${(e as Error).message}). Turn off "Finish the video here" to post it as an edit.`);
          }
          const local = URL.createObjectURL(file);
          let cover_url: string | undefined;
          setBusy("Making the cover…");
          try { cover_url = await uploadFile(await captureCover(local, coverAt, []), "image"); } catch { /* the feed falls back to the video */ }
          URL.revokeObjectURL(local);
          const up = new BgUpload(file);
          const unsub = up.subscribe((st) => setBusy(`Uploading… ${st.pct}%`));
          let res;
          try { res = await up.wait(); } finally { unsub(); }
          if ("streamUid" in res) { streamUid = res.streamUid; streamLen = total; media = { media_type: "video", ...(cover_url ? { cover_url } : {}) }; }
          else media = { media_type: "video", media_url: res.url, ...(cover_url ? { cover_url } : {}) };
        } else {
          const url = await remoteOf(source, "Uploading the video…");
          const edit: VideoEdit = { start: clip.start, end: clip.end, overlays: layers, volume: s.volume };
          let cover_url: string | undefined;
          setBusy("Making the cover…");
          try {
            cover_url = await uploadFile(await captureCover(source.url, clip.start + coverAt, layers.filter((l) => showsAt(l, coverAt))), "image");
          } catch { /* the feed falls back to the video */ }
          media = { media_type: "video", media_url: url, video_edit: edit, ...(cover_url ? { cover_url } : {}) };
        }
      } else if (s.format === "photo") {
        const out: string[] = [];
        for (let i = 0; i < s.photos.length; i++) out.push(await remoteOf(s.media.find((m) => m.id === s.photos[i])!, `Uploading photo ${i + 1} of ${s.photos.length}…`));
        media = out.length > 1 ? { images: out, ...(s.photoSeconds ? { images_auto: s.photoSeconds } : {}) } : { media_type: "image", media_url: out[0] };
      } else if (s.format === "voice" && voiceFile) {
        setBusy("Uploading audio…");
        media = { media_type: "voice", media_url: await uploadFile(voiceFile.blob, "voice"), duration_seconds: voiceFile.seconds, waveform_data: voiceFile.waveform };
      } else if (s.format === "poll") {
        media = { poll: { question: s.question.trim(), options: opts.slice(0, pollPics.length ? 2 : 4), ...(pollPics.length ? { images: pollPics } : {}) } };
      }

      const body = {
        kind: "confession",
        confession: s.text.trim() || (s.format === "poll" ? s.question.trim() : undefined),
        font_style: "classic",
        ...(topicNote ? { tags: [topicNote] } : {}),
        sensitivity: s.mature ? "mature" : "general",
        publisher_opt_in: s.share,
        ...(s.format === "video" && s.guestPreview ? { guest_preview: true } : {}),
        ...(s.sensitive ? { sensitive: true } : {}),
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
    clean.current = null;
    setStep("pick"); setDraftId(null); setVoiceFile(null); setPublished(null); setError(""); setCopied(false); setShowIssues(false);
  }

  function back() {
    setError("");
    if (step === "post" && (s.format === "video" || s.format === "photo")) setStep("edit");
    else if (step !== "pick") { if (!hasWork || s === clean.current) reset(); else setLeaving(true); }
  }
  const hasWork = s.clip || s.photos.length || s.text.trim() || s.question.trim() || voiceFile;

  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(""), 3000);
    return () => clearTimeout(t);
  }, [note]);

  useEffect(() => {
    const el = folderRef.current;
    if (!el) return;
    const onCancel = () => { folderOpen.current = false; setBusy(""); };
    el.addEventListener("cancel", onCancel);
    return () => el.removeEventListener("cancel", onCancel);
  }, [step, bulk, watchDir, published]);

  function openFolder() {
    folderOpen.current = true;
    const onBack = () => { if (folderOpen.current) setBusy("Reading the folder…"); };
    window.addEventListener("focus", onBack, { once: true });
    folderRef.current?.click();
  }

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
        {published.offer ? (
          <>
            <h2>{published.scheduledFor ? "The offer is queued." : "The offer is running."}</h2>
            <p>It shows as Sponsored, after drops it fits. Add sales from the network under Ads.</p>
          </>
        ) : published.finishing ? (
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
          {published.offer ? <Link href="/admin/ads" className="st-btn primary">Open Ads</Link>
            : published.id ? <Link href={`/drop/${published.id}`} className="st-btn primary">See it</Link> : <Link href="/" className="st-btn primary">View the feed</Link>}
          <button type="button" className="st-btn" onClick={reset}>Post another</button>
        </div>
      </div>
    );
  }

  const postLabel = s.laterAt ? "Schedule" : isOffer ? "Run offer" : "Post";

  return (
    <div className={`st st-step-${step}`}>
      <header className="st-top">
        {step !== "pick" ? <button type="button" className="st-round" onClick={back} aria-label="Back"><ArrowLeft size={20} strokeWidth={2} /></button> : null}
        {step === "pick" ? (
          <div className="st-title">
            <h2>Post a drop</h2>
            <p>Shows in the feed as Anonixx.</p>
          </div>
        ) : (
          <ol className="st-steps" aria-label="Steps">
            <li aria-current={step === "edit" ? "step" : undefined}>Make</li>
            <li className="bar" aria-hidden />
            <li aria-current={step === "post" ? "step" : undefined}>Post</li>
          </ol>
        )}
        {step !== "pick" ? <button type="button" className="st-btn ghost" disabled={!!busy} onClick={keep}>{saved ? "Saved" : "Save draft"}</button> : null}
        {step === "edit" ? (
          <button type="button" className="st-btn primary" disabled={!!busy}
            onClick={() => (blocker ? setError(blocker) : (setError(""), setStep("post")))}>Next</button>
        ) : null}
      </header>

      {error || busy || note ? <div className={`st-msg${error ? " bad" : ""}`} role={error ? "alert" : "status"}>{error || busy || note}</div> : null}

      <input
        ref={fileRef}
        type="file"
        hidden
        multiple={s.format === "photo"}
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
          folderOpen.current = false;
          setBusy("");
          const vids = Array.from(e.target.files || []).filter(isVideoFile);
          e.target.value = "";
          if (vids.length) setBulk(vids);
          else setError("No videos in that folder.");
        }}
      />

      {step === "pick" ? (
        <PickStep
          onPick={pickFormat}
          onFiles={dropFiles}
          onDraft={loadDraft}
          onFolder={openFolder}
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
          : <EditStep s={s} set={set} onError={setError} />
      ) : (
        <>
          <PostStep s={s} set={set} isSuper={isSuper} offerMeta={offerMeta} voiceFile={voiceFile} onVoiceFile={setVoiceFile} bestTimes={bestTimes} topicNote={topicNote} render={render} onRender={setRender} onError={setError}
            issue={showIssues ? issue : null} />
          <div className="st-postbar">
            <button type="button" className="st-btn primary" disabled={!!busy} onClick={publish}>{busy ? "Working…" : postLabel}</button>
          </div>
        </>
      )}

      {leaving ? (
        <Sheet onClose={() => { if (!busy) setLeaving(false); }}>
          <div className="st-leave">
            <button type="button" className="st-leave-row danger" disabled={!!busy} onClick={() => { setLeaving(false); reset(); }}>
              <Trash2 size={22} strokeWidth={2} aria-hidden />Discard
            </button>
            <button type="button" className="st-leave-row" disabled={!!busy} onClick={saveAndLeave}>
              <FileText size={22} strokeWidth={2} aria-hidden />{busy ? "Saving…" : "Save draft"}
            </button>
          </div>
        </Sheet>
      ) : null}
    </div>
  );
}
