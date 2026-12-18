import Link from "next/link";
import { publishedGuides } from "@/lib/guides";

export const LINKS: [string, string][] = [
  ["/confessions", "Anonymous Confessions"],
  ["/connections", "Dating & Connections"],
  ["/lives", "Live Conversations"],
  ["/join", "About Anonixx"],
];

/** Crawlable links to the main public destinations, shared by every public page. */
export default function SiteFooter() {
  const links = publishedGuides().length ? [...LINKS, ["/guides", "Guides"] as [string, string]] : LINKS;
  return (
    <footer className="site-footer">
      <nav aria-label="Explore Anonixx">
        {links.map(([href, label]) => <Link key={href} href={href}>{label}</Link>)}
      </nav>
      <p>
        <Link href="/terms">Terms</Link> · <Link href="/privacy">Privacy</Link> · <Link href="/support">Support</Link> · 18+ only
      </p>
    </footer>
  );
}

/** The same links as a quiet rail beside the feed on wide screens. */
export function HomeRail() {
  return (
    <nav className="home-rail" aria-label="Explore Anonixx">
      {LINKS.map(([href, label]) => <Link key={href} href={href}>{label}</Link>)}
    </nav>
  );
}
