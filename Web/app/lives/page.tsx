import type { Metadata } from "next";
import Link from "next/link";
import LivesPage, { LiveTile } from "@/components/lives/LivesPage";
import { fetchLiveNow, SITE_URL } from "@/lib/api";
import { SITE_CARD } from "@/lib/siteCard";

const TITLE = "Live Conversations: Anonymous Lives";
const DESCRIPTION =
  "Join anonymous hosts live on Anonixx. Watch a free 30-second preview, then stay with coins, chat in real time, or go live yourself. 18+.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/lives" },
  openGraph: { title: TITLE, description: DESCRIPTION, url: `${SITE_URL}/lives`, images: [SITE_CARD] },
};

async function Intro() {
  const lives = (await fetchLiveNow())?.lives ?? [];
  const on = lives.length > 0;
  return (
    <div className="lp">
      <section className="lp-room">
        <p className={`lp-on${on ? " live" : ""}`}>ON NOW</p>
        {on ? (
          <>
            <h2>{lives.length === 1 ? "One person is live." : `${lives.length} people are live.`}</h2>
            <div className="lv-grid">{lives.slice(0, 4).map((l) => <LiveTile key={l.id} live={l} />)}</div>
            <p className="lp-lede">Watch free for 30 seconds, then stay with coins.</p>
            <Link href="/login?next=/lives" className="lp-btn wide">Explore Live</Link>
          </>
        ) : (
          <>
            <h2>Nobody&apos;s live right now.</h2>
            <p className="lp-lede">The room is yours. Go live under a hidden name, set your price, and keep most of what people pay to stay.</p>
            <Link href="/login?next=/lives/new" className="lp-btn wide">Go live</Link>
            <Link href="/" className="lp-more">Read confessions while you wait</Link>
          </>
        )}
      </section>
      {on ? null : <p className="lp-note lp-pad">When someone is live, their cover shows here with a free 30-second preview.</p>}

      <section className="lp-sec lp-pad">
        <h2>Two ways in</h2>
        <div className="lp-two">
          <div><h3>Watch</h3><p>Preview free for 30 seconds. Stay with the coins the host set, chat and send gifts.</p></div>
          <div><h3>Host</h3><p>Confirm you&apos;re 18+, add payout details, then pick a title, a cover and your price. Go live now or schedule it.</p></div>
        </div>
      </section>

      <section className="lp-sec lp-pad">
        <h2>What hosts keep</h2>
        <p className="lp-big lp-serif">80%</p>
        <p>of every entry, and all of your gifts. Your name stays hidden the whole time.</p>
      </section>

      <section className="lp-sec lp-pad">
        <h2>More on Anonixx</h2>
        <ul className="lp-arrows">
          <li><Link href="/confessions">Anonymous confessions</Link></li>
          <li><Link href="/connections">How connections work</Link></li>
        </ul>
      </section>
    </div>
  );
}

export const revalidate = 60;

export default function Page() {
  return <LivesPage intro={<Intro />} />;
}
