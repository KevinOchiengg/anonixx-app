import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { fetchPublicPlace, SITE_URL, teaser } from "@/lib/api";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import { SITE_CARD } from "@/lib/siteCard";

export const revalidate = 3600;
export async function generateStaticParams() { return []; }

// Below this, the page is too thin to index; the links on it are still followed.
const INDEX_MIN = 5;

type Params = { params: Promise<{ place: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { place } = await params;
  const page = await fetchPublicPlace(place);
  if (!page) return { title: "Not found", robots: { index: false } };
  const title = `${page.label} Confessions: Anonymous Stories from ${page.label}`;
  const description = `Anonymous confessions from ${page.label}: love, secrets, nights out and the things people never say out loud. Read them or share yours on Anonixx.`;
  return {
    title,
    description,
    alternates: { canonical: `${SITE_URL}/confessions/${place}` },
    ...(page.posts.length < INDEX_MIN ? { robots: { index: false, follow: true } } : {}),
    openGraph: { title, description, url: `${SITE_URL}/confessions/${place}`, images: [SITE_CARD] },
  };
}

export default async function PlacePage({ params }: Params) {
  const { place } = await params;
  const page = await fetchPublicPlace(place);
  if (!page) notFound();
  const url = `${SITE_URL}/confessions/${place}`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "CollectionPage", "@id": url, url, name: `${page.label} confessions`, isPartOf: { "@id": `${SITE_URL}/#website` } },
      { "@type": "BreadcrumbList", itemListElement: [
        { "@type": "ListItem", position: 1, name: "Anonixx", item: SITE_URL },
        { "@type": "ListItem", position: 2, name: "Anonymous Confessions", item: `${SITE_URL}/confessions` },
        { "@type": "ListItem", position: 3, name: page.label, item: url },
      ] },
    ],
  };

  return (
    <>
      <SiteHeader />
      <main className="land">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
        <nav className="land-crumbs" aria-label="Breadcrumb">
          <Link href="/">Anonixx</Link><span>/</span><Link href="/confessions">Confessions</Link><span>/</span><span>{page.label}</span>
        </nav>
        <header className="land-hero">
          <h1>{page.label} confessions</h1>
          <p>What people in {page.label} say when nobody knows it&apos;s them.</p>
          <Link href="/signup?next=/compose" className="land-cta">Share your confession</Link>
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
        <div className="land-end">
          <h2>Meet people in {page.label}, anonymously.</h2>
          <p>Knock on someone&apos;s Room and link up only if you both say yes.</p>
          <Link href="/connections" className="land-cta">Explore connections</Link>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
