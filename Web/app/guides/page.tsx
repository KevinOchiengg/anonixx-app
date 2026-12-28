import type { Metadata } from "next";
import Link from "next/link";
import { SITE_URL } from "@/lib/api";
import { GUIDE_GROUPS, publishedGuides, readMinutes } from "@/lib/guides";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import { SITE_CARD } from "@/lib/siteCard";

const TITLE = "Guides: Confessions, Connections and Meeting People";
const DESCRIPTION = "Short, honest guides to confessing anonymously, meeting people online and keeping it safe.";

export function generateMetadata(): Metadata {
  return {
    title: TITLE,
    description: DESCRIPTION,
    alternates: { canonical: "/guides" },
    ...(publishedGuides().length ? {} : { robots: { index: false, follow: true } }),
    openGraph: { title: TITLE, description: DESCRIPTION, url: `${SITE_URL}/guides`, images: [SITE_CARD] },
  };
}

export default function GuidesPage() {
  const guides = publishedGuides();
  let n = 0;
  return (
    <>
      <SiteHeader />
      <main className="lp lp-pad">
        <header className="lp-masthead">
          <h1>Guides</h1>
          <p className="lp-lede">Confessing anonymously, meeting people online, and keeping it safe.</p>
        </header>
        {guides.length ? (
          <nav aria-label="Guides" className="lp-toc">
            {GUIDE_GROUPS.map(([key, label]) => {
              const list = guides.filter((g) => g.group === key);
              if (!list.length) return null;
              return (
                <section key={key}>
                  <h2 className="lp-kicker">{label}</h2>
                  <ol>
                    {list.map((g) => {
                      n += 1;
                      return (
                        <li key={g.slug}>
                          <Link href={`/guides/${g.slug}`}>
                            <span className="lp-num lp-serif">{String(n).padStart(2, "0")}</span>
                            <span><b>{g.title}</b><small>{readMinutes(g)} min read</small></span>
                          </Link>
                        </li>
                      );
                    })}
                  </ol>
                </section>
              );
            })}
          </nav>
        ) : <p className="lp-note">New guides are on the way.</p>}
        <section className="lp-close">
          <p className="lp-serif">Read enough? Say yours.</p>
          <Link href="/signup?next=/compose" className="lp-btn">Share your confession</Link>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
