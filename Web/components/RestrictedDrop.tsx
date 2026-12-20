"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Lock } from "lucide-react";
import { api, type Post } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import Feed from "./Feed";

/** A linked 18+ drop, loaded in the browser so Google only ever gets this page, marked noindex.
 * Says so plainly when it's gone. */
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
    <main className="page adult-lock">
      <div className="adult-card">
        <span className="adult-icon"><Lock size={26} strokeWidth={2} aria-hidden /></span>
        <h1>{gone ? "It's gone." : "Behind closed doors."}</h1>
        {gone ? (
          <>
            <p>Deleted, or its time ran out.</p>
            <div className="cta"><Link href="/" className="pill">Back to the feed</Link></div>
          </>
        ) : <p className="muted">Opening…</p>}
      </div>
    </main>
  );
}
