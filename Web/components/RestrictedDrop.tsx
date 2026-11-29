"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Lock } from "lucide-react";
import { api, type Post } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import AgeGate from "./AgeGate";
import Feed from "./Feed";

/** A linked 18+ drop: sign in, confirm age, then it opens. Says so plainly when it's gone. */
export default function RestrictedDrop({ id }: { id: string }) {
  const { user, ready } = useAuth();
  const verified = !!user?.age_verified;
  const [post, setPost] = useState<Post | null>(null);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    if (!ready || !user || !verified) return;
    api<{ post: Post }>(`/drops/single/${id}`, { adult: true })
      .then((r) => setPost(r.post))
      .catch(() => setGone(true));
  }, [ready, user, verified, id]);

  if (post) return <Feed initialPosts={[post]} initialCursor={null} startId={id} />;

  return (
    <main className="page adult-lock">
      <div className="adult-card">
        <span className="adult-icon"><Lock size={26} strokeWidth={2} aria-hidden /></span>
        <h1>{gone ? "It's gone." : "Behind closed doors."}</h1>
        {!ready || (user && verified && !gone) ? (
          <p className="muted">Opening…</p>
        ) : !user ? (
          <>
            <p>This confession is 18+. Sign in to read it.</p>
            <div className="cta">
              <Link href={`/login?next=/drop/${id}`} className="pill">Sign in</Link>
              <Link href={`/signup?next=/drop/${id}`} className="pill ghost">Join free</Link>
            </div>
          </>
        ) : !verified ? (
          <AgeGate compact onDone={() => {}} />
        ) : (
          <>
            <p>Deleted, or its time ran out.</p>
            <div className="cta"><Link href="/" className="pill">Back to the feed</Link></div>
          </>
        )}
      </div>
    </main>
  );
}
