"use client";
// Super admin's Share sheet: the drop as an Anonixx-look video or photos for TikTok, X, Telegram and Clapper,
// our own pages, or the link. App twin: Frontend/src/components/feed/AdminShareSheet.jsx.
import { useEffect, useRef, useState } from "react";
import { Check, ChevronLeft, Clapperboard, Download, Instagram, Link2, Loader2, Share2 } from "lucide-react";
import { TelegramLogo, TikTokLogo, WhatsAppLogo, XLogo } from "./BrandLogos";
import Sheet from "./Sheet";
import PagesSheet from "./PagesSheet";
import { api, ApiError, type Post } from "@/lib/api";
import { ago } from "@/lib/activity";
import { dropShareUrl, myInviteCode, handCaption, shareTarget, type ShareMedium } from "@/lib/shareLink";

type App = "tiktok" | "x" | "telegram" | "clapper" | "save";
type SocialFile = { status: "ready" | "making" | "failed"; kind: "video" | "photo"; urls: string[]; caption: string; telegram: boolean; x_link: string };
type Posted = Partial<Record<App, { at: string; by_hand: boolean }>>;
type Job = { id: string; status: string; error?: string; platforms: { telegram?: { status?: string; url?: string; error?: string } } };

const APPS: Record<App, { name: string; look: "clean" | "home"; tile: string; icon: React.ReactNode }> = {
  tiktok: { name: "TikTok", look: "clean", tile: "so-black", icon: <TikTokLogo /> },
  x: { name: "X", look: "clean", tile: "so-black", icon: <XLogo /> },
  telegram: { name: "Telegram", look: "home", tile: "so-telegram", icon: <TelegramLogo /> },
  clapper: { name: "Clapper", look: "clean", tile: "", icon: <Clapperboard aria-hidden /> },
  save: { name: "Save", look: "clean", tile: "", icon: <Download aria-hidden /> },
};
const POLL_MS = 3000;
const GIVE_UP_MS = 10 * 60_000;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function Tile({ label, tile = "", posted, onClick, href, children }: { label: string; tile?: string; posted?: boolean; onClick?: () => void; href?: string; children: React.ReactNode }) {
  const inner = <><span className={`so-tile ${tile}`}>{children}</span>{label}{posted ? <span className="so-posted"><Check aria-hidden />Posted</span> : null}</>;
  return href
    ? <a className="so-app" href={href} target="_blank" rel="noopener noreferrer" onClick={onClick}>{inner}</a>
    : <button type="button" className="so-app" onClick={onClick}>{inner}</button>;
}

/** What's left to do inside the other app. */
function stepsFor(app: App, photo: boolean, saved: boolean, copied: boolean): string[] {
  const paste = copied ? "Press and hold the caption box, then Paste." : "Add your caption.";
  if (saved) return [`Upload the saved ${photo ? "photos" : "video"}.`, paste, "Post it."];
  if (app === "telegram") return ["Pick your channel.", copied ? "Check the caption is there. If not, paste it." : "Add your caption.", "Send it."];
  if (app === "tiktok") return [photo ? "Choose to post it, not Message." : "Tap Video, not Message.", "Tap Next until you see the caption box.", paste, "Tap Post."];
  return [copied ? "Check the caption is there. If not, paste it." : "Add your caption.", "Tap Post."];
}

function download(files: File[]) {
  for (const file of files) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  }
}

/** Makes the file, then hands it to the phone's share menu, the Telegram channel or the downloads. */
function Prepare({ post, app, allPosted, onBack, onShared, onPosted }: {
  post: Post; app: App; allPosted: Posted; onBack: () => void; onShared: () => void; onPosted: (p: Posted) => void;
}) {
  const { name, look } = APPS[app];
  const posted = allPosted[app];
  const [made, setMade] = useState<SocialFile | null>(null);
  const [files, setFiles] = useState<File[] | null>(null);
  const [preview, setPreview] = useState("");
  const [caption, setCaption] = useState(post.content || "");
  const [error, setError] = useState("");
  const [tries, setTries] = useState(0);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<{ title: string; text: string; url?: string } | null>(null);
  const [finish, setFinish] = useState<{ saved: boolean; copied: boolean } | null>(null);
  const [marking, setMarking] = useState(false);
  const counted = useRef(false);
  const live = useRef(true);
  const photo = post.media_type === "image";
  const what = photo ? "photos" : "video";

  useEffect(() => {
    live.current = true;
    let on = true;
    let blobUrl = "";
    (async () => {
      try {
        const until = Date.now() + GIVE_UP_MS;
        let f = await api<SocialFile>(`/publisher/drops/${post.id}/file`, { method: "POST", body: { look } });
        if (on) setCaption((c) => (c === (post.content || "") ? f.caption : c));
        let misses = 0;
        while (on && f.status === "making" && Date.now() < until) {
          await wait(POLL_MS);
          if (!on) return;
          try {
            f = await api<SocialFile>(`/publisher/drops/${post.id}/file?look=${look}&t=${Date.now()}`);
            misses = 0;
          } catch (e) {
            if (++misses > 5) throw e;
          }
        }
        if (!on) return;
        if (f.status !== "ready") throw new Error();
        // Loaded before the button shows: the share menu only opens straight after a tap.
        const blobs = await Promise.all(f.urls.map(async (u) => {
          const res = await fetch(u);
          if (!res.ok) throw new Error();
          return res.blob();
        }));
        if (!on) return;
        const [type, ext] = f.kind === "video" ? ["video/mp4", "mp4"] : ["image/jpeg", "jpg"];
        blobUrl = URL.createObjectURL(blobs[0]);
        setPreview(blobUrl);
        setFiles(blobs.map((b, i) => new File([b], `anonixx-${i + 1}.${ext}`, { type })));
        setMade(f);
      } catch (e) {
        if (on) setError(e instanceof ApiError && e.status && e.status < 500 ? e.message : `Couldn't make the ${what}. Try again.`);
      }
    })();
    return () => { on = false; live.current = false; if (blobUrl) URL.revokeObjectURL(blobUrl); };
  }, [post.id, post.content, look, what, tries]);

  const toChannel = app === "telegram" && !!made?.telegram;

  async function postToChannel() {
    setSending(true);
    setError("");
    try {
      let { job } = await api<{ job: Job }>(`/publisher/drops/${post.id}`, { method: "POST", body: { platforms: ["telegram"], caption } });
      while (live.current && ["queued", "processing"].includes(job.status)) {
        await wait(POLL_MS);
        try { job = (await api<{ job: Job }>(`/publisher/jobs/${job.id}?t=${Date.now()}`)).job; } catch { /* try again */ }
      }
      if (!live.current) return;
      const r = job.platforms.telegram;
      if (r?.status === "posted") { onShared(); onPosted({ ...allPosted, telegram: { at: new Date().toISOString(), by_hand: false } }); setDone({ title: "It's live.", text: `Your channel has the ${what} and the link.`, url: r.url }); }
      else if (r?.status === "unconfirmed") setDone({ title: "Check your channel.", text: "It may be live. Look before you post it again." });
      else setError(r?.error || job.error || "Couldn't post. Try again.");
    } catch (e) {
      if (live.current) setError(e instanceof ApiError ? e.message : "Couldn't post. Try again.");
    } finally {
      if (live.current) setSending(false);
    }
  }

  async function mark(on: boolean) {
    setMarking(true);
    setError("");
    try {
      const r = await api<{ posted: Posted }>(`/publisher/drops/${post.id}/posted`, { method: "POST", body: { app, posted: on } });
      onPosted(r.posted);
      if (on) onBack();
    } catch {
      if (live.current) setError("Couldn't save that. Try again.");
    } finally {
      if (live.current) setMarking(false);
    }
  }

  function handedOver(saved: boolean, copied: boolean) {
    if (!counted.current) onShared();
    counted.current = true;
    setFinish({ saved, copied });
  }

  async function send() {
    if (!files || !made) return;
    setError("");
    if (toChannel) { await postToChannel(); return; }
    if (app === "save") { download(files); onShared(); setDone({ title: "Saved.", text: "It's in your downloads." }); return; }
    const text = app === "x" ? handCaption(caption, made.x_link, 280) : handCaption(caption, "anonixx.com");
    const copied = navigator.clipboard?.writeText(text).then(() => true, () => false) ?? Promise.resolve(false);
    if (!navigator.canShare?.({ files })) {
      download(files);
      handedOver(true, await copied);
      return;
    }
    try {
      await navigator.share({ files, text });
      handedOver(false, await copied);
    } catch (e) {
      if ((e as DOMException)?.name !== "AbortError") setError(`Couldn't open ${name}. Try again.`);
    }
  }

  if (done) {
    return (
      <div className="so-done">
        <span><Check aria-hidden /></span>
        <h2>{done.title}</h2>
        <p>{done.text}</p>
        {done.url ? <a className="btn ghost" href={done.url} target="_blank" rel="noopener noreferrer">View post</a> : null}
        <button type="button" className="btn" onClick={onBack}>Share somewhere else</button>
      </div>
    );
  }

  if (finish) {
    return (
      <div className="so-finish">
        <span className={`so-tile ${APPS[app].tile}`}>{APPS[app].icon}</span>
        <h2>Finish in {name}</h2>
        <p>It isn&apos;t posted yet.</p>
        <ol>{stepsFor(app, photo, finish.saved, finish.copied).map((step) => <li key={step}>{step}</li>)}</ol>
        {error ? <p className="small err" role="alert">{error}</p> : null}
        <button type="button" className="btn" onClick={() => mark(true)} disabled={marking}>{marking ? "Saving…" : "I posted it"}</button>
        <button type="button" className="btn ghost" onClick={send}>{finish.saved ? "Save it again" : `Open ${name} again`}</button>
      </div>
    );
  }

  const ready = !!files;
  return (
    <>
      <div className="so-head">
        <button type="button" onClick={onBack} aria-label="Back"><ChevronLeft aria-hidden /></button>
        <h3>{app === "save" ? `Save the ${what}` : toChannel ? "Post to Telegram" : `Share to ${name}`}</h3>
      </div>
      {posted ? (
        <p className="so-already">
          <Check aria-hidden />Posted {ago(posted.at)}
          {posted.by_hand ? <button type="button" onClick={() => mark(false)} disabled={marking}>Not posted?</button> : null}
        </p>
      ) : null}
      <div className="so-prep">
        <div className="so-preview">
          {!preview ? <Loader2 className={error ? "" : "spin"} aria-hidden />
            : photo ? <img src={preview} alt={`The drop as it will look on ${name}`} />
              : <video src={preview} muted loop autoPlay playsInline aria-label={`The drop as it will look on ${name}`} />}
        </div>
        {app !== "save" ? (
          <label className="so-cap">Caption
            <textarea value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={1900} disabled={sending} />
          </label>
        ) : null}
      </div>
      {error ? <p className="small err" role="alert">{error}</p> : null}
      {error && !ready ? (
        <button type="button" className="btn so-go" onClick={() => { setError(""); setTries((n) => n + 1); }}>Try again</button>
      ) : (
        <button type="button" className="btn so-go" onClick={send} disabled={!ready || sending}>
          {!ready ? `Making your ${what}…` : sending ? "Posting…" : app === "save" ? `Save ${what}` : toChannel ? "Post to our channel" : `Open ${name}`}
        </button>
      )}
      <p className="so-note" aria-live="polite">
        {error ? "" : !ready ? "The first time can take a few minutes." : toChannel ? "Goes straight to the channel." : app === "save" ? "" : `This copies the caption. Pick ${name} in the next menu.`}
      </p>
    </>
  );
}

export default function SocialShare({ post, uid, onClose, onCopied }: { post: Post; uid?: string; onClose: () => void; onCopied: () => void }) {
  const [app, setApp] = useState<App | null>(null);
  const [pages, setPages] = useState(false);
  const [posted, setPosted] = useState<Posted>({});
  const [code, setCode] = useState<string | null>(null);
  useEffect(() => {
    let on = true;
    myInviteCode(uid).then((c) => { if (on) setCode(c); });
    return () => { on = false; };
  }, [uid]);

  const byHand = post.kind !== "hookup";
  useEffect(() => {
    if (!byHand) return;
    let on = true;
    api<{ posted: Posted }>(`/publisher/drops/${post.id}/posted?t=${Date.now()}`).then((r) => { if (on) setPosted(r.posted); }).catch(() => {});
    return () => { on = false; };
  }, [post.id, byHand]);

  const counted = () => { api(`/drops/${post.id}/share`, { method: "POST" }).catch(() => {}); };
  const url = (m: ShareMedium) => dropShareUrl(post.id, m, code);

  async function copy() {
    try { await navigator.clipboard.writeText(url("copy")); counted(); onCopied(); } catch { /* blocked */ }
    onClose();
  }
  async function more() {
    try { await navigator.share({ url: url("native") }); counted(); } catch { /* dismissed */ }
    onClose();
  }

  if (pages) return <PagesSheet dropId={post.id} onClose={onClose} />;
  if (app) return <Sheet onClose={onClose} closeX><Prepare key={app} post={post} app={app} allPosted={posted} onBack={() => setApp(null)} onShared={counted}
    onPosted={setPosted} /></Sheet>;

  const what = post.media_type === "image" ? "photos" : "video";
  return (
    <Sheet title="Share" onClose={onClose} closeX>
      {byHand ? (
        <section className="so-group">
          <h4>Post the {what}</h4>
          <div className="so-grid">
            {(["tiktok", "x", "telegram", "clapper"] as const).map((id) => (
              <Tile key={id} label={APPS[id].name} tile={APPS[id].tile} posted={!!posted[id]} onClick={() => setApp(id)}>{APPS[id].icon}</Tile>
            ))}
            <Tile label="Our pages" tile="so-pages" onClick={() => setPages(true)}><Instagram aria-hidden /></Tile>
            <Tile label={`Save ${what}`} onClick={() => setApp("save")}>{APPS.save.icon}</Tile>
          </div>
        </section>
      ) : null}
      <section className="so-group">
        <h4>Send the link</h4>
        <div className="so-grid">
          <Tile label="WhatsApp" tile="so-whatsapp" href={shareTarget("whatsapp", url("whatsapp"))} onClick={() => { counted(); onClose(); }}><WhatsAppLogo /></Tile>
          <Tile label="Copy link" onClick={copy}><Link2 aria-hidden /></Tile>
          {typeof navigator !== "undefined" && "share" in navigator ? <Tile label="More" onClick={more}><Share2 aria-hidden /></Tile> : null}
        </div>
      </section>
    </Sheet>
  );
}
