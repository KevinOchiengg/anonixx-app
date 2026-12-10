"use client";
// WhatsApp first: where most shares go. Every link is tagged and carries the sharer's invite code.
import { useEffect, useState } from "react";
import { AtSign, Link2, MessageCircle, Send, Share2 } from "lucide-react";
import Sheet from "./Sheet";
import { api } from "@/lib/api";
import { dropShareUrl, myInviteCode, shareTarget, type ShareMedium } from "@/lib/shareLink";

export default function ShareSheet({ dropId, uid, onClose, onCopied }: {
  dropId: string; uid?: string; onClose: () => void; onCopied: () => void;
}) {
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
  const out = (m: "whatsapp" | "telegram" | "x", label: string, Icon: typeof Send) => (
    <a className="opt-row" href={shareTarget(m, url(m))} target="_blank" rel="noopener noreferrer" onClick={() => { counted(); onClose(); }}>
      <span className="pm-ic"><Icon aria-hidden /></span>{label}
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

  return (
    <Sheet title="Share" onClose={onClose} closeX>
      <div className="post-menu">
        {out("whatsapp", "WhatsApp", MessageCircle)}
        {out("telegram", "Telegram", Send)}
        {out("x", "X", AtSign)}
        <button type="button" className="opt-row" onClick={copy}><span className="pm-ic"><Link2 aria-hidden /></span>Copy link</button>
        {native ? <button type="button" className="opt-row" onClick={more}><span className="pm-ic"><Share2 aria-hidden /></span>More</button> : null}
      </div>
    </Sheet>
  );
}
