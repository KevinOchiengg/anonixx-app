import type { Metadata } from "next";
import Link from "next/link";
import { SITE_URL } from "@/lib/api";
import SiteFooter from "@/components/SiteFooter";

const TITLE = "Dating & Connections: Meet People Anonymously";
const DESCRIPTION =
  "Meet people on Anonixx without giving yourself away. Knock on a Room, link up when you both say yes, and chat privately. 18+.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/connections" },
  openGraph: { title: TITLE, description: DESCRIPTION, url: `${SITE_URL}/connections`, images: [{ url: "/og", width: 1200, height: 630 }] },
};

const STEPS = [
  { h: "Find someone", p: "A drop, a Live or a Room catches your eye. Everyone shows up under a hidden name." },
  { h: "Knock", p: "Send a Knock with a short note. The owner sees it on their list and decides." },
  { h: "Link Up", p: "If they Let you In, a private chat opens for the two of you. If not, nothing opens." },
];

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
      <main className="land">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
        <nav className="land-crumbs" aria-label="Breadcrumb"><Link href="/">Anonixx</Link><span>/</span><span>Connections</span></nav>
        <header className="land-hero">
          <h1>Meet people without giving yourself away.</h1>
          <p>Anonixx is where curiosity turns into conversation. Read someone&apos;s drop, Knock on their Room, and link up only when you both want to.</p>
          <Link href="/signup?next=/" className="land-cta">Explore connections</Link>
        </header>

        <section>
          <h2>How connecting works</h2>
          <div className="land-steps">
            {STEPS.map((s, i) => (
              <div key={s.h} className="land-step"><b>{i + 1}</b><h3>{s.h}</h3><p>{s.p}</p></div>
            ))}
          </div>
        </section>

        <section>
          <h2>Private chat, on your terms</h2>
          <p>
            Once you link up, you get a one-to-one chat in your Rooms. Send messages, photos and voice notes, or start a
            call when you&apos;re both ready. Chats stay between the two of you and never appear on the feed or in search.
          </p>
        </section>

        <section>
          <h2>Dating, hookups or just talking</h2>
          <p>
            People come for different things, and drops say what they&apos;re after. Some want a date, some want someone
            to talk to at night, some want something casual. Nobody is matched for you. You choose who to Knock on, and
            they choose whether to answer.
          </p>
        </section>

        <section>
          <h2>Mutual by design</h2>
          <p>
            Nothing happens unless both people say yes. Phone numbers and contact details are blocked in drops, so nobody
            gets pushed off the app before they&apos;re ready. Every account is 18+, drops are moderated, and anyone can be
            blocked or reported in one tap.
          </p>
          <p>New to meeting people online? Read <Link href="/confessions">anonymous confessions</Link> first, or catch someone on a <Link href="/lives">Live</Link>.</p>
        </section>

        <section className="land-faq">
          <h2>Questions</h2>
          {FAQ.map((f) => <details key={f.q}><summary>{f.q}</summary><p>{f.a}</p></details>)}
        </section>

        <div className="land-end">
          <h2>Someone out there is wondering about you too.</h2>
          <Link href="/signup?next=/" className="land-cta">Explore connections</Link>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
