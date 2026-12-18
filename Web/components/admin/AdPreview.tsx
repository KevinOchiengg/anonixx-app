"use client";
/* eslint-disable @next/next/no-img-element -- previews show local files and any host */
/** A phone-sized picture of an ad as it shows in the feed (components/AdDrop.tsx). */
import { ChevronRight, Heart, MessageSquareMore, Share } from "lucide-react";
import { splitHook } from "@/lib/captionHook";
import { compact } from "@/lib/api";
import { formatPrice } from "@/lib/price";
import "@/app/adpreview.css";

export type PreviewAd = {
  title: string;
  advertiser_name?: string | null;
  advertiser_avatar?: string | null;
  cta?: string | null;
  price?: number | null;
  currency?: string | null;
  media_url?: string | null;
  media_type?: string | null;
  likes?: number;
  comments?: number;
  shares?: number;
};

export default function AdPreview({ ad }: { ad: PreviewAd }) {
  const parts = splitHook(ad.title || "");
  const name = ad.advertiser_name?.trim() || "Anonixx";
  const video = ad.media_type === "video";
  return (
    <div className="adp-phone" aria-label="Ad preview">
      {ad.media_url ? (
        video ? <video className="adp-media" src={ad.media_url} muted loop autoPlay playsInline /> : <img className="adp-media" src={ad.media_url} alt="" />
      ) : <div className="adp-media adp-empty">Add a photo or video</div>}
      <div className="adp-shade" />
      <div className="adp-rail">
        <span className="adp-logo"><img src={ad.advertiser_avatar || "/icon.png"} alt="" /></span>
        <span><Heart aria-hidden />{compact(ad.likes || 0)}</span>
        <span><MessageSquareMore aria-hidden />{compact(ad.comments || 0)}</span>
        <span><Share aria-hidden />{compact(ad.shares || 0)}</span>
      </div>
      <div className="adp-foot">
        <b className="adp-name">{name}</b>
        <p className="adp-cap">
          {ad.title ? (parts ? <><b>{parts.hook}</b>{parts.rest ? <><br />{parts.rest}</> : null}</> : ad.title) : <span className="adp-ph">Your caption shows here</span>}
        </p>
        <span className="adp-tag">Sponsored{ad.price ? ` · ${formatPrice(ad.price, ad.currency)}` : ""}</span>
        <span className="adp-cta">{ad.cta?.trim() || "Check it out"}<ChevronRight aria-hidden /></span>
      </div>
    </div>
  );
}
