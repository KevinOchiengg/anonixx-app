import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { fetchPublicTopic, SITE_URL, teaser } from "@/lib/api";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import { SITE_CARD } from "@/lib/siteCard";

export const revalidate = 3600;
// None at build time; each is built on its first visit, then cached (without this, every visit renders).
export async function generateStaticParams() { return []; }

type Params = { params: Promise<{ topic: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { topic } = await params;
  const page = await fetchPublicTopic(topic);
  if (!page) return { title: "Not found", robots: { index: false } };
  const title = `${page.label} confessions`;
  const description = `Anonymous ${page.label.toLowerCase()} confessions. Real stories, no names, no trace.`;
  return {
    title,
    description,
    alternates: { canonical: `${SITE_URL}/topics/${topic}` },
    ...(page.posts.length < 3 ? { robots: { index: false, follow: true } } : {}),
    openGraph: { title, description, url: `${SITE_URL}/topics/${topic}`, images: [SITE_CARD] },
  };
}

export default async function TopicPage({ params }: Params) {
  const { topic } = await params;
  const page = await fetchPublicTopic(topic);
  if (!page) notFound();
  const url = `${SITE_URL}/topics/${topic}`;
  const crumbs = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Anonixx", item: SITE_URL },
      { "@type": "ListItem", position: 2, name: "Anonymous Confessions", item: `${SITE_URL}/confessions` },
      { "@type": "ListItem", position: 3, name: `${page.label} confessions`, item: url },
    ],
  };
  return (
    <>
    <SiteHeader />
    <main className="topic-page">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(crumbs) }} />
      <header>
        <nav className="land-crumbs" aria-label="Breadcrumb"><Link href="/">Anonixx</Link><span>/</span><Link href="/confessions">Confessions</Link><span>/</span><span>{page.label}</span></nav>
        <h1>{page.label} confessions</h1>
        <p>Said anonymously. Nobody knows who wrote them.</p>
      </header>
      <ol className="topic-list">
        {page.posts.map((p) => (
          <li key={p.id}>
            <Link href={`/drop/${p.id}`}>
              <p>{teaser(p.content, 280) || "A confession with a photo or video."}</p>
              <span>{p.time_ago} · {p.likes_count || 0} likes · {p.thread_count || 0} replies</span>
            </Link>
          </li>
        ))}
      </ol>
      <footer>
        <Link href="/confessions" className="topic-cta">More anonymous confessions</Link>
      </footer>
    </main>
    <SiteFooter />
    </>
  );
}
