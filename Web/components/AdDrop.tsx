"use client";
// A feed ad that scrolls like a drop: full-screen media, the advertiser on the rail, likes, comments
// and shares, the caption with an "Ad" tag, and a full-width button. Double tap likes; hold for "Not interested".
// Taps go through /ads/{id}/go so they're counted; views, likes, shares and hides are counted too.
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { EyeOff, Link2 } from "lucide-react";
import { SoundOff } from "./feedicons";
import { api, API_URL, compact, getDeviceId, type FeedAd } from "@/lib/api";
import { splitHook } from "@/lib/captionHook";
import { useAuth } from "@/lib/auth";
import AuthorAvatar from "./AuthorAvatar";
import { Comment, Heart, Share } from "./icons";
import Sheet from "./Sheet";
import { TAP_GAP } from "./VideoPlayer";

function href(ad: FeedAd): { url: string; internal: boolean } {
  const drop = ad.link_url.match(/^anonixx:\/\/drop\/([\w-]+)/);
  if (drop) return { url: `/drop/${drop[1]}`, internal: true };
  const room = ad.link_url.match(/^anonixx:\/\/room\/([\w-]+)/);
  if (room) return { url: `/room/${room[1]}`, internal: true };
  return { url: `${API_URL}/ads/${ad.id}/go?v=${encodeURIComponent(getDeviceId())}&c=0`, internal: false };
}

const track = (ad: FeedAd, type: string) => api(`/ads/${ad.id}/event`, { body: { type, variant: ad.variant ?? null } }).catch(() => {});

type Props = {
  ad: FeedAd;
  index: number;
  isActive: boolean;
  muted: boolean;
  onToggleMute: () => void;
  onHide: (id: string) => void;
  onComments: (ad: FeedAd) => void;
  onPatch: (id: string, p: Partial<FeedAd>) => void;
  onToast: (msg: string) => void;
};

export default function AdDrop({ ad, index, isActive, muted, onToggleMute, onHide, onComments, onPatch, onToast }: Props) {
  const { user } = useAuth();
  const [menu, setMenu] = useState(false);
  const counted = useRef(false);
  const adRef = useRef(ad);
  adRef.current = ad;
  const video = useRef<HTMLVideoElement>(null);
  const press = useRef(0);
  const lastTap = useRef(0);
  const [burst, setBurst] = useState<{ id: number; x: number; y: number; rot: number } | null>(null);
  const link = href(ad);
  const parts = splitHook(ad.title);
  const isVideo = ad.media_type === "video" && !!ad.media_url;

  useEffect(() => {
    if (isActive && !counted.current) { counted.current = true; track(adRef.current, "seen"); }
    const v = video.current;
    if (!v) return;
    if (isActive) v.play().catch(() => {}); else v.pause();
  }, [isActive, ad.id]);

  function like() {
    const on = !ad.liked;
    track(ad, on ? "like" : "unlike");
    onPatch(ad.id, { liked: on, likes_count: Math.max(0, (ad.likes_count || 0) + (on ? 1 : -1)) });
  }

  async function share() {
    const url = link.internal ? `${window.location.origin}${link.url}` : `${API_URL}/ads/${ad.id}/go`;
    try {
      if (navigator.share) await navigator.share({ url });
      else { await navigator.clipboard.writeText(url); onToast("Link copied"); }
      track(ad, "share");
      onPatch(ad.id, { shares_count: (ad.shares_count || 0) + 1 });
    } catch { /* share sheet dismissed */ }
  }

  // Double tap likes (never unlikes), with a heart where it lands, like drops.
  function mediaTap(e: React.MouseEvent<HTMLElement>) {
    const now = Date.now();
    if (now - lastTap.current < TAP_GAP) {
      const box = e.currentTarget.getBoundingClientRect();
      setBurst((b) => ({ id: (b?.id ?? 0) + 1, x: e.clientX - box.left, y: e.clientY - box.top, rot: Math.round(Math.random() * 40 - 20) }));
      if (!ad.liked) like();
    }
    lastTap.current = now;
  }

  function open() {
    track(ad, "tap");
    if (link.internal) window.location.assign(link.url);
    else window.open(link.url, "_blank", "noopener,noreferrer");
  }

  function pressStart(e: React.PointerEvent) {
    if ((e.target as Element).closest("button, a, .sheet")) return;
    press.current = window.setTimeout(() => setMenu(true), 500);
  }
  const pressEnd = () => window.clearTimeout(press.current);

  const cover = isVideo ? ad.cover_url : ad.media_url;
  const name = ad.advertiser_name || "Anonixx";
  return (
    <section
      className="slide has-media ad-drop"
      aria-label={`Ad by ${name}`}
      data-idx={index}
      onPointerDown={pressStart}
      onPointerUp={pressEnd}
      onPointerLeave={pressEnd}
      onPointerCancel={pressEnd}
      onContextMenu={(e) => { e.preventDefault(); setMenu(true); }}
    >
      <div className="media" onClick={mediaTap}>
        {burst ? (
          <span key={burst.id} className="heart-burst" style={{ left: burst.x, top: burst.y, ["--rot" as string]: `${burst.rot}deg` }} aria-hidden>
            <Heart filled />
          </span>
        ) : null}
        {isVideo ? (
          <video ref={video} className="ad-media" src={ad.media_url!} poster={ad.cover_url || undefined} muted={muted} loop playsInline preload="metadata" />
        ) : cover ? (
          <Image className="ad-media" src={cover} alt="" fill sizes="100vw" />
        ) : <div className="ad-media ad-plain" />}
      </div>

      <div className="caption" style={{ position: "relative", zIndex: 2 }}>
        <button type="button" className="ad-who" onClick={open}>{name}</button>
        <p className="confession ad-cap">
          {parts ? <><span className="cap-hook">{parts.hook}</span>{parts.rest}</> : ad.title}
        </p>
        <span className="ad-tag">Ad</span>
        <button type="button" className="ad-cta-bar" onClick={open}>{ad.cta || "Check it out"}</button>
      </div>

      <div className="rail">
        <button type="button" onClick={open} aria-label={`Open ${name}`} className="r-ava">
          <AuthorAvatar src={ad.advertiser_avatar || (ad.ad_type === "house" ? "/icon.png" : null)} seed={ad.advertiser_id || ad.id} name={name} gender={ad.advertiser_gender} size={44} />
        </button>
        <button type="button" onClick={like} aria-label="Like" aria-pressed={!!ad.liked} className={`r-act r-like${ad.liked ? " liked on" : ""}`}>
          <Heart filled={!!ad.liked} />{compact(ad.likes_count || 0)}
        </button>
        <button type="button" onClick={() => onComments(ad)} aria-label="Comments" className="r-act r-cmt">
          <Comment />{compact(ad.comments_count || 0)}
        </button>
        <button type="button" onClick={share} aria-label="Share" className="r-act r-share">
          <Share />{compact(ad.shares_count || 0)}
        </button>
        {isVideo && muted ? (
          <button type="button" onClick={onToggleMute} aria-label="Turn sound on" className="sound-rail r-act r-sound">
            <SoundOff />
          </button>
        ) : null}
      </div>

      {menu ? (
        <Sheet onClose={() => setMenu(false)} closeX>
          <div className="post-menu">
            <button className="opt-row" onClick={() => { setMenu(false); share(); }}>
              <span className="pm-ic"><Link2 /></span>Share
            </button>
            <button className="opt-row" onClick={() => { setMenu(false); track(ad, "hide"); onHide(ad.id); onToast(user ? "Got it. Fewer like this." : "Hidden"); }}>
              <span className="pm-ic"><EyeOff /></span>Not interested
            </button>
          </div>
        </Sheet>
      ) : null}
    </section>
  );
}
