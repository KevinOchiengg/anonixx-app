"use client";
import Image from "next/image";
import Link from "next/link";
import { ChevronRight, Lock } from "./feedicons";
import AuthorAvatar from "./AuthorAvatar";
import { startsLabel, type LiveCard } from "@/lib/lives";

export function LiveSlide({ live, index }: { live: LiveCard; index: number }) {
  const on = live.status === "live";
  return (
    <section className="slide promo-slide" aria-label="Promoted live" data-idx={index}>
      <div className="promo-center">
        <Link href={`/lives/${live.id}`} className="lvp-card">
          <span className="lvp-media">
            {live.cover_url ? <Image src={live.cover_url} alt="" fill sizes="100vw" /> : (
              <span className="lvp-ava"><AuthorAvatar src={live.host.avatar_url} seed={live.host.id} name={live.host.name} gender={live.host.gender} size={96} /></span>
            )}
            <span className={`lvp-badge${on ? " on" : ""}`}>{on ? "LIVE NOW" : `Starts ${startsLabel(live.starts_at)}`}</span>
          </span>
          <span className="lvp-host">{live.host.name || "Anonymous"} · Promoted</span>
          <span className="lvp-title">{live.title}</span>
          <span className="lvp-cta">{on ? "Watch free preview" : "See the live"}<ChevronRight /></span>
        </Link>
      </div>
    </section>
  );
}
