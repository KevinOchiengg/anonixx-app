"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api, type Post } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import Feed from "./Feed";
import BottomNav from "./BottomNav";
import { SideNav } from "./FeedSide";
import { Wordmark } from "./Wordmark";

/** A linked 18+ drop, loaded in the browser so Google only ever gets this page, marked noindex.
 * While it loads, it looks like the feed it opens into. */
export default function RestrictedDrop({ id }: { id: string }) {
  const { ready } = useAuth();
  const [post, setPost] = useState<Post | null>(null);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    if (!ready) return;
    api<{ post: Post }>(`/drops/single/${id}`, { adult: true })
      .then((r) => setPost(r.post))
      .catch(() => setGone(true));
  }, [ready, id]);

  if (post) return <Feed initialPosts={[post]} initialCursor={null} startId={id} />;

  return (
    <div className="stage feed-stage">
      <SideNav />
      <div className="phone hasnav">
        <header className="topbar">
          <Link href="/" className="wordmark" aria-label="Anonixx home"><Wordmark height={22} /></Link>
        </header>
        <div className="scroller">
          <section className={`slide limit-slide net-slide${gone ? " gone-slide" : ""}`}>
            {gone ? (
              <>
                <h2>This drop isn&apos;t available.</h2>
                <p>It was deleted, or it expired.</p>
                <Link href="/" className="pill">Back to Anonixx</Link>
              </>
            ) : (
              <span className="vp-buffer" role="status" aria-label="Loading" />
            )}
          </section>
        </div>
        <BottomNav />
      </div>
    </div>
  );
}
