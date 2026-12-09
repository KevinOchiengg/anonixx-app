import type { Metadata } from "next";
import Link from "next/link";
import LivesPage from "@/components/lives/LivesPage";
import { SITE_URL } from "@/lib/api";

const TITLE = "Live Conversations: Anonymous Lives";
const DESCRIPTION =
  "Join anonymous hosts live on Anonixx. Watch a free 30-second preview, then stay with coins, chat in real time, or go live yourself. 18+.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/lives" },
  openGraph: { title: TITLE, description: DESCRIPTION, url: `${SITE_URL}/lives`, images: [{ url: "/og", width: 1200, height: 630 }] },
};

function Intro() {
  return (
    <div className="land" style={{ paddingTop: 8 }}>
      <header className="land-hero">
        <h2 style={{ fontSize: 28, margin: 0 }}>Anonymous, live, right now.</h2>
        <p>Hosts go live under a hidden name. Drop in for a free 30-second preview, stay with coins, and talk in real time.</p>
        <Link href="/login?next=/lives" className="land-cta">Explore Live</Link>
      </header>
      <section>
        <h3>How Lives work</h3>
        <p>Pick a Live that&apos;s on now or set a reminder for one coming up. The preview is free. If you want to stay, you join with the coins the host has set, then chat with the host and send gifts.</p>
      </section>
      <section>
        <h3>Go live yourself</h3>
        <p>Confirm you&apos;re 18+, add your payout details, then pick a title, a cover and your price. Go live now or schedule it, earn from entries and gifts, and keep your name hidden the whole time.</p>
      </section>
      <section>
        <h3>More on Anonixx</h3>
        <p>Read <Link href="/confessions">anonymous confessions</Link> or see how <Link href="/connections">connections</Link> work.</p>
      </section>
    </div>
  );
}

export default function Page() {
  return <LivesPage intro={<Intro />} />;
}
