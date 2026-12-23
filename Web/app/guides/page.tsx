import type { Metadata } from "next";
import Link from "next/link";
import { SITE_URL } from "@/lib/api";
import { publishedGuides } from "@/lib/guides";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";

const TITLE = "Guides: Confessions, Connections and Meeting People";
const DESCRIPTION = "Short, honest guides to confessing anonymously, meeting people online and keeping it safe.";

export function generateMetadata(): Metadata {
  return {
    title: TITLE,
    description: DESCRIPTION,
    alternates: { canonical: "/guides" },
    ...(publishedGuides().length ? {} : { robots: { index: false, follow: true } }),
    openGraph: { title: TITLE, description: DESCRIPTION, url: `${SITE_URL}/guides` },
  };
}

export default function GuidesPage() {
  const guides = publishedGuides();
  return (
    <>
      <SiteHeader />
      <main className="land">
        <nav className="land-crumbs" aria-label="Breadcrumb"><Link href="/">Anonixx</Link><span>/</span><span>Guides</span></nav>
        <header className="land-hero">
          <h1>Guides</h1>
          <p>{DESCRIPTION}</p>
        </header>
        {guides.length ? (
          <ol className="topic-list">
            {guides.map((g) => (
              <li key={g.slug}>
                <Link href={`/guides/${g.slug}`}><p><b>{g.title}</b></p><span>{g.description}</span></Link>
              </li>
            ))}
          </ol>
        ) : <p className="guide-meta">New guides are on the way.</p>}
      </main>
      <SiteFooter />
    </>
  );
}
