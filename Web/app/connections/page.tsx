import type { Metadata } from "next";
import Link from "next/link";
import { SITE_URL } from "@/lib/api";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import { SITE_CARD } from "@/lib/siteCard";

const TITLE = "Dating & Connections: Meet People Anonymously";
const DESCRIPTION =
  "Meet people on Anonixx without giving yourself away. Knock on a Room, link up when you both say yes, and chat privately. 18+.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/connections" },
  openGraph: { title: TITLE, description: DESCRIPTION, url: `${SITE_URL}/connections`, images: [SITE_CARD] },
};

const FAQ = [
  { q: "Is it free to connect?", a: "Reading, posting and reacting are free. A Link Up costs coins, held when you Knock and kept only if you're let in. If you're declined, don't hear back within 7 days, or the other person never writes, the coins come back. Two people who Knock on each other link up free." },
  { q: "Can anyone message me?", a: "No. A private chat opens only after you Let someone In. Until then they can't reach you privately." },
  { q: "Will people see who I am?", a: "Not unless you tell them. You appear under a hidden name, and your email and phone number are never shown." },
  { q: "What if someone makes me uncomfortable?", a: "Block or report them in one tap. Blocked people can't Knock, message or see your drops." },
  { q: "Who can join?", a: "Adults only. You must be 18 or older." },
];

export default function ConnectionsPage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebPage", "@id": `${SITE_URL}/connections`, url: `${SITE_URL}/connections`, name: TITLE, description: DESCRIPTION, isPartOf: { "@id": `${SITE_URL}/#website` } },
      { "@type": "BreadcrumbList", itemListElement: [
        { "@type": "ListItem", position: 1, name: "Anonixx", item: SITE_URL },
        { "@type": "ListItem", position: 2, name: "Dating & Connections", item: `${SITE_URL}/connections` },
      ] },
      { "@type": "FAQPage", mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) },
    ],
  };

  return (
    <>
      <SiteHeader />
      <main className="lp">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
        <header className="lp-hero lp-pad">
          <h1>Meet people without giving yourself away.</h1>
          <p className="lp-lede">Here is how one connection happens, start to finish.</p>
        </header>

        <section aria-label="How connecting works" className="lp-pad">
          <ol className="lp-line">
            <li>
              <div className="lp-step">
                <p className="lp-kicker">You read</p>
                <div className="lp-post">
                  <small>VelvetFox · Hookup</small>
                  <p className="lp-serif">New in town, tired of small talk. Somebody show me where the good coffee is.</p>
                </div>
              </div>
            </li>
            <li>
              <div className="lp-step">
                <p className="lp-kicker">You Knock</p>
                <div className="lp-bubble me">I know a place with terrible chairs and perfect coffee.</div>
                <p>A short note. They see it on their list and decide. Your coins are held, not spent.</p>
              </div>
            </li>
            <li>
              <div className="lp-step">
                <p className="lp-kicker">They let you in</p>
                <div className="lp-choice" aria-hidden><span>Decline</span><span>Accept</span></div>
                <p>If they say no, or don&apos;t answer within 7 days, your coins come back.</p>
              </div>
            </li>
            <li>
              <div className="lp-step">
                <p className="lp-kicker">You talk</p>
                <div className="lp-bubble them">Terrible chairs. Bold opening. Go on.</div>
                <p>A private chat for the two of you, still under hidden names. Messages, photos, voice notes, and a call when you&apos;re both ready.</p>
              </div>
            </li>
          </ol>
          <Link href="/signup?next=/" className="lp-btn wide">Explore connections</Link>
        </section>

        <section className="lp-sec lp-pad">
          <h2>Dating, hookups or just talking</h2>
          <p>
            Drops say what people are after: a date, someone to talk to at night, something casual. Nobody is matched for
            you. You choose who to Knock on, and they choose whether to answer. Contact details are blocked in drops, every
            drop is moderated, and every account is 18+.
          </p>
          <p>New here? Read <Link href="/confessions">anonymous confessions</Link> first, or catch someone on a <Link href="/lives">Live</Link>.</p>
        </section>

        <section className="lp-sec lp-pad">
          <h2>Asked a lot</h2>
          <div className="lp-qa">
            {FAQ.map((f) => <div key={f.q}><h3>{f.q}</h3><p>{f.a}</p></div>)}
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
