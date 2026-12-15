"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth";
import BottomNav from "./BottomNav";
import { ArrowLeft } from "lucide-react";
import { Wordmark } from "./Wordmark";

/** The Anonixx wordmark at the top of pages, as on sign-in and in the app. */
export function BrandMark() {
  return <Link href="/" className="brand-row" aria-label="Anonixx home"><Wordmark height={15} /></Link>;
}

export default function AppShell({
  title,
  back,
  right,
  children,
  brand = true,
  header = true,
  guest,
}: {
  title: string;
  back?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
  /** Show the coral brand mark above the header (off inside chats and Rooms). */
  brand?: boolean;
  /** Hide the title bar (chats draw their own header with the back arrow). */
  header?: boolean;
  /** Shown instead of the sign-in prompt to guests and to search engines (server-rendered). */
  guest?: React.ReactNode;
}) {
  const { user, ready } = useAuth();
  const path = usePathname() || "/";

  return (
    <div className="stage">
      <div className="phone hasnav">
        {brand ? <BrandMark /> : null}
        {header ? <header className="apphead">
          {back ? <Link href={back} className="back" aria-label="Back">
            <ArrowLeft size={20} strokeWidth={2} aria-hidden />
          </Link> : <span />}
          <h1>{title}</h1>
          <span className="apphead-right">{right}</span>
        </header> : null}
        <div className="pagebody">
          {guest && (!ready || !user) ? (
            guest
          ) : !ready ? (
            <p className="muted center">Loading…</p>
          ) : !user ? (
            <div className="empty">
              <h2>Sign in to continue</h2>
              <p>It takes a minute and your name stays hidden.</p>
              <div className="row">
                <Link href={`/login?next=${encodeURIComponent(path)}`} className="pill">Sign in</Link>
                <Link href={`/signup?next=${encodeURIComponent(path)}`} className="pill ghost">Join for free</Link>
              </div>
            </div>
          ) : (
            children
          )}
        </div>
        <BottomNav />
      </div>
    </div>
  );
}
