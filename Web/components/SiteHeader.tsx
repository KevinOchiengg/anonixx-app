"use client";

import Link from "next/link";
import { Wordmark } from "@/components/Wordmark";
import { useAuth } from "@/lib/auth";

/** The bar at the top of every public page: the logo home, and Sign in / Join for guests. */
export default function SiteHeader() {
  const { user } = useAuth();
  return (
    <header className="site-header">
      <Link href="/" className="wordmark" aria-label="Anonixx home"><Wordmark height={22} /></Link>
      {!user ? (
        <nav aria-label="Account">
          <Link href="/login" className="pill ghost">Sign in</Link>
          <Link href="/signup" className="pill">Join</Link>
        </nav>
      ) : null}
    </header>
  );
}
