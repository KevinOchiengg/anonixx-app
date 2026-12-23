import type { Metadata } from "next";
import Link from "next/link";
import { fetchPublicConfessions, SITE_URL, teaser } from "@/lib/api";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";

export const revalidate = 3600;

const TITLE = "Anonymous Confessions: Read and Share Secrets";
const DESCRIPTION =
  "Read anonymous confessions people could never say out loud, and share your own under a hidden name. Love, heartbreak, desire and secrets on Anonixx.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/confessions" },
  openGraph: { title: TITLE, description: DESCRIPTION, url: `${SITE_URL}/confessions`, images: [{ url: "/og", width: 1200, height: 630 }] },
};

const STEPS = [
  { h: "Write it", p: "Say the thing you've been carrying. Add a photo, video or voice note if you want." },
  { h: "Stay hidden", p: "It posts under a hidden name. Your email and phone number are never shown." },
  { h: "Get read", p: "Strangers react, reply and save it. You find out who feels the same." },
];

export default async function ConfessionsPage() {
  const data = await fetchPublicConfessions();
  const posts = data?.posts ?? [];
  const topics = data?.topics ?? [];
  const places = data?.places ?? [];

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "CollectionPage", "@id": `${SITE_URL}/confessions`, url: `${SITE_URL}/confessions`, name: TITLE, description: DESCRIPTION, isPartOf: { "@id": `${SITE_URL}/#website` } },
      { "@type": "BreadcrumbList", itemListElement: [
        { "@type": "ListItem", position: 1, name: "Anonixx", item: SITE_URL },
        { "@type": "ListItem", position: 2, name: "Anonymous Confessions", item: `${SITE_URL}/confessions` },
      ] },
    ],
  };

  return (
    <>
      <SiteHeader />
      <main className="land">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
        <nav className="land-crumbs" aria-label="Breadcrumb"><Link href="/">Anonixx</Link><span>/</span><span>Confessions</span></nav>
        <header className="land-hero">
          <h1>Anonymous confessions</h1>
          <p>The things people never say out loud: who they want, what they regret, what they did and never told anyone. All of it anonymous.</p>
          <Link href="/signup?next=/compose" className="land-cta">Share your confession</Link>
        </header>

        {topics.length ? (
          <section>
            <h2>Confessions by topic</h2>
            <ul className="land-chips">
              {topics.map((t) => <li key={t.id}><Link href={`/topics/${t.id}`}>{t.label} confessions</Link></li>)}
            </ul>
          </section>
        ) : null}

        {places.length ? (
          <section>
            <h2>Confessions by city</h2>
            <ul className="land-chips">
              {places.map((p) => <li key={p.id}><Link href={`/confessions/${p.id}`}>{p.label}</Link></li>)}
            </ul>
          </section>
        ) : null}

        {posts.length ? (
          <section>
            <h2>Confessions people are reading</h2>
            <ol className="topic-list">
              {posts.map((p) => (
                <li key={p.id}>
                  <Link href={`/drop/${p.id}`}>
                    <p>{teaser(p.content, 280) || "A confession with a photo or video."}</p>
                    <span>{p.time_ago} · {p.likes_count || 0} likes · {p.thread_count || 0} replies</span>
                  </Link>
                </li>
              ))}
            </ol>
          </section>
        ) : null}

        <section>
          <h2>How anonymous confessions work</h2>
          <div className="land-steps">
            {STEPS.map((s, i) => (
              <div key={s.h} className="land-step"><b>{i + 1}</b><h3>{s.h}</h3><p>{s.p}</p></div>
            ))}
          </div>
        </section>

        <section>
          <h2>What keeps it anonymous</h2>
          <p>
            You choose a hidden name, and that&apos;s all anyone sees. Drops with phone numbers or contact details are
            blocked, every drop is moderated, and you can delete yours or your whole account at any time. Leave out
            details that point to you, like your workplace or street, and your confession stays yours.
          </p>
        </section>

        <section>
          <h2>From confession to conversation</h2>
          <p>
            Sometimes a reader wants to know the person behind a drop. They can Knock, and nothing opens unless you say
            yes. <Link href="/connections">See how connections work</Link>.
          </p>
        </section>

        <div className="land-end">
          <h2>Say what you can&apos;t say out loud.</h2>
          <Link href="/signup?next=/compose" className="land-cta">Share your confession</Link>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
