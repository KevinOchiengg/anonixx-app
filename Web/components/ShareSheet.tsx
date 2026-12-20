"use client";
// WhatsApp first: where most shares go. Every link is tagged and carries the sharer's invite code.
import { useEffect, useState } from "react";
import { Film, ImageIcon, Instagram, Link2, Share2 } from "lucide-react";
import { TelegramLogo, WhatsAppLogo, XLogo } from "./BrandLogos";
import Sheet from "./Sheet";
import PagesSheet from "./PagesSheet";
import { api } from "@/lib/api";
import { dropShareUrl, myInviteCode, shareTarget, type ShareMedium } from "@/lib/shareLink";

export default function ShareSheet({ dropId, uid, video, file, caption, pages, onClose, onCopied }: {
  dropId: string; uid?: string; video?: boolean; file?: "video" | "photo"; caption?: string; pages?: boolean; onClose: () => void; onCopied: (note?: string) => void;
}) {
  const [toPages, setToPages] = useState(false);
  const [making, setMaking] = useState(false);
  const [videoError, setVideoError] = useState("");
  const [code, setCode] = useState<string | null>(null);
  const [native, setNative] = useState(false);
  useEffect(() => {
    setNative(typeof navigator.share === "function");
    let live = true;
    myInviteCode(uid).then((c) => { if (live) setCode(c); });
    return () => { live = false; };
  }, [uid]);

  const counted = () => { api(`/drops/${dropId}/share`, { method: "POST" }).catch(() => {}); };
  const url = (m: ShareMedium) => dropShareUrl(dropId, m, code);
  const out = (m: "whatsapp" | "telegram" | "x", label: string, Logo: typeof XLogo) => (
    <a className="opt-row" href={shareTarget(m, url(m))} target="_blank" rel="noopener noreferrer" onClick={() => { counted(); onClose(); }}>
      <span className={`pm-ic pm-brand pm-${m}`}><Logo /></span>{label}
    </a>
  );

  async function copy() {
    try { await navigator.clipboard.writeText(url("copy")); counted(); onCopied(); } catch { /* blocked */ }
    onClose();
  }

  async function more() {
    try { await navigator.share({ url: url("native") }); counted(); } catch { /* dismissed */ }
    onClose();
  }

  // Shares the files through the phone's share menu, or downloads them where that isn't available.
  async function sendFiles(srcs: string[], type: string, ext: string) {
    const blobs = await Promise.all(srcs.map(async (s) => (await fetch(s)).blob()));
    const files = blobs.map((b, i) => new File([b], `anonixx-${i + 1}.${ext}`, { type }));
    if (navigator.canShare?.({ files })) {
      await navigator.share({ files, text: url("native") }).catch(() => {});
      return;
    }
    blobs.forEach((b, i) => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(b);
      a.download = files[i].name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    });
  }

  // A voice drop as a short video (wall, moving wave, caption); for the super admin, a video or photo
  // drop with its caption and an anonixx.com watermark. Ready for TikTok, Instagram and Status.
  async function shareVideo() {
    // Copied while the tap still counts as a user gesture; Instagram and TikTok can't take a caption from another app.
    const captionCopied = caption ? navigator.clipboard?.writeText(caption).then(() => true, () => false) : Promise.resolve(false);
    setMaking(true);
    setVideoError("");
    try {
      if (file) {
        const { urls } = await api<{ urls: string[] }>(`/drops/${dropId}/share-file`, { method: "POST", timeout: 330000 });
        await (file === "video" ? sendFiles(urls, "video/mp4", "mp4") : sendFiles(urls, "image/jpeg", "jpg"));
      } else {
        const { url: src } = await api<{ url: string }>(`/drops/${dropId}/audiogram`, { method: "POST", timeout: 150000 });
        await sendFiles([src], "video/mp4", "mp4");
      }
      counted();
      if (await captionCopied) onCopied("Caption copied. Paste it in Instagram.");
      onClose();
    } catch {
      setVideoError(file === "photo" ? "Couldn't make the photos. Try again." : "Couldn't make the video. Try again.");
    } finally {
      setMaking(false);
    }
  }

  if (toPages) return <PagesSheet dropId={dropId} onClose={onClose} />;

  return (
    <Sheet title="Share" onClose={onClose} closeX>
      <div className="post-menu">
        {pages ? (
          <button type="button" className="opt-row" onClick={() => setToPages(true)}>
            <span className="pm-ic pm-pages"><Instagram aria-hidden /></span>Post to our pages
          </button>
        ) : null}
        {video || file ? (
          <button type="button" className="opt-row" onClick={shareVideo} disabled={making}>
            <span className="pm-ic">{file === "photo" ? <ImageIcon aria-hidden /> : <Film aria-hidden />}</span>
            {file === "photo" ? (making ? "Making your photos…" : "Share as photos") : (making ? "Making your video…" : "Share as video")}
          </button>
        ) : null}
        {videoError ? <p className="small err" role="alert">{videoError}</p> : null}
        {out("whatsapp", "WhatsApp", WhatsAppLogo)}
        {out("telegram", "Telegram", TelegramLogo)}
        {out("x", "X", XLogo)}
        <button type="button" className="opt-row" onClick={copy}><span className="pm-ic"><Link2 aria-hidden /></span>Copy link</button>
        {native ? <button type="button" className="opt-row" onClick={more}><span className="pm-ic"><Share2 aria-hidden /></span>More</button> : null}
      </div>
    </Sheet>
  );
}
