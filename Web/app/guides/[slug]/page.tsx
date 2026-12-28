import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SITE_URL } from "@/lib/api";
import { GUIDES, guideBySlug, relatedGuides } from "@/lib/guides";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import { SITE_CARD } from "@/lib/siteCard";

type Params = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return GUIDES.map((g) => ({ slug: g.slug }));
}
export const dynamicParams = false;

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const g = guideBySlug((await params).slug);
  if (!g) return { title: "Not found", robots: { index: false } };
  return {
    // Long titles drop the "| Anonixx" ending so Google doesn't cut them off.
    title: g.title.length > 50 ? { absolute: g.title } : g.title,
    description: g.description,
    alternates: { canonical: `/guides/${g.slug}` },
    ...(g.draft ? { robots: { index: false, follow: false } } : {}),
    openGraph: { type: "article", title: g.title, description: g.description, url: `${SITE_URL}/guides/${g.slug}`, publishedTime: g.date, images: [SITE_CARD] },
  };
}

export default async function GuidePage({ params }: Params) {
  const g = guideBySlug((await params).slug);
  if (!g) notFound();
  const url = `${SITE_URL}/guides/${g.slug}`;
  const org = { "@type": "Organization", name: "Anonixx", url: SITE_URL, logo: `${SITE_URL}/icon.png` };
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Article", "@id": url, headline: g.title, description: g.description, datePublished: g.date, url, author: org, publisher: org, image: `${SITE_URL}${SITE_CARD.url}` },
      { "@type": "BreadcrumbList", itemListElement: [
        { "@type": "ListItem", position: 1, name: "Anonixx", item: SITE_URL },
        { "@type": "ListItem", position: 2, name: "Guides", item: `${SITE_URL}/guides` },
        { "@type": "ListItem", position: 3, name: g.title, item: url },
      ] },
    ],
  };
  const related = g.draft ? [] : relatedGuides(g.slug);
  const date = new Date(g.date).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

  return (
    <>
      <SiteHeader />
      <main className="land">
        {g.draft ? null : <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />}
        <nav className="land-crumbs" aria-label="Breadcrumb"><Link href="/">Anonixx</Link><span>/</span><Link href="/guides">Guides</Link></nav>
        {g.draft ? <p className="guide-draft">Draft: not published or indexed yet.</p> : null}
        <article className="guide-body">
          <header className="land-hero">
            <h1>{g.title}</h1>
            <p className="guide-meta">Anonixx · {date}</p>
            <p>{g.intro}</p>
          </header>
          {g.sections.map((s) => (
            <section key={s.h}>
              <h2>{s.h}</h2>
              {s.p.map((p) => <p key={p.slice(0, 40)}>{p}</p>)}
            </section>
          ))}
        </article>
        <div className="land-end">
          <Link href={g.cta.href.startsWith("/compose") ? "/signup?next=/compose" : g.cta.href} className="land-cta">{g.cta.label}</Link>
        </div>
        {related.length ? (
          <nav className="guide-related" aria-labelledby="related-h">
            <h2 id="related-h">Related guides</h2>
            <ul>
              {related.map((r) => <li key={r.slug}><Link href={`/guides/${r.slug}`}>{r.title}</Link></li>)}
            </ul>
          </nav>
        ) : null}
      </main>
      <SiteFooter />
    </>
  );
}
