import type { Metadata } from "next";
import Link from "next/link";
import { fetchPublicConfessions, SITE_URL, teaser, type Post } from "@/lib/api";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import { SITE_CARD } from "@/lib/siteCard";

export const revalidate = 3600;

const TITLE = "Anonymous Confessions: Read and Share Secrets";
const DESCRIPTION =
  "Read anonymous confessions people could never say out loud, and share your own under a hidden name. Love, heartbreak, desire and secrets on Anonixx.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/confessions" },
  openGraph: { title: TITLE, description: DESCRIPTION, url: `${SITE_URL}/confessions`, images: [SITE_CARD] },
};

/** Bold the opening sentence when it's short, the way the feed card reads. */
function Quote({ text }: { text: string }) {
  const m = text.match(/^(.{8,90}?[.!?])\s+(.+)$/s);
  return <p className="lp-quote lp-serif">{m ? <><b>{m[1]}</b> {m[2]}</> : text}</p>;
}

function Wall({ posts, label, top }: { posts: Post[]; label: string; top?: boolean }) {
  return (
    <ol className={`lp-wall${top ? " after" : ""}`} aria-label={label}>
      {posts.map((p) => (
        <li key={p.id}>
          <Link href={`/drop/${p.id}`} className="lp-pad">
            <Quote text={teaser(p.content, 220) || "A confession with a photo or video."} />
            <small>{p.time_ago}{p.thread_count ? ` · ${p.thread_count} ${p.thread_count === 1 ? "reply" : "replies"}` : ""}</small>
          </Link>
        </li>
      ))}
    </ol>
  );
}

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
      <main className="lp">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
        <header className="lp-hero lp-pad">
          <h1>The things people never say out loud.</h1>
          <p className="lp-lede">Anonymous confessions: who they want, what they regret, what they did and never told anyone.</p>
        </header>

        {posts.length ? <Wall posts={posts.slice(0, 4)} label="Confessions people are reading" /> : null}

        <section className="lp-turn">
          <h2>Your turn.</h2>
          <p>Write it, post it under a hidden name, and see who feels the same.</p>
          <Link href="/signup?next=/compose" className="lp-btn">Share your confession</Link>
        </section>

        {posts.length > 4 ? <Wall posts={posts.slice(4)} label="More confessions" top /> : null}
        {posts.length ? <Link href="/" className="lp-more lp-pad">Read more confessions →</Link> : null}

        {topics.length ? (
          <section className="lp-sec lp-pad">
            <h2>Confessions about</h2>
            <ul className="lp-arrows">
              {topics.map((t) => <li key={t.id}><Link href={`/topics/${t.id}`}>{t.label}</Link></li>)}
            </ul>
          </section>
        ) : null}

        {places.length ? (
          <section className="lp-sec lp-pad">
            <h2>Confessions by city</h2>
            <ul className="lp-arrows">
              {places.map((p) => <li key={p.id}><Link href={`/confessions/${p.id}`}>{p.label}</Link></li>)}
            </ul>
          </section>
        ) : null}

        <section className="lp-sec lp-pad">
          <h2>How it stays anonymous</h2>
          <p>
            You post under a hidden name. Your email and phone number are never shown, drops with contact details are
            blocked, and you can delete yours at any time. Leave out details that point to you, like your workplace or
            street.
          </p>
          <p>
            If a reader wants to know the person behind a drop, they can Knock, and nothing opens unless you say
            yes. <Link href="/connections">See how connections work</Link>.
          </p>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
