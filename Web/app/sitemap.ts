import type { MetadataRoute } from "next";
import { fetchPublicPlaces, fetchPublicTopics, fetchSitemap, SITE_URL } from "@/lib/api";
import { publishedGuides } from "@/lib/guides";

export const revalidate = 3600;

const MAX_PAGES = 10; // 10 × 5000 = 50,000 URLs, the sitemap protocol limit

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries: MetadataRoute.Sitemap = [
    { url: SITE_URL, changeFrequency: "hourly", priority: 1 },
    { url: `${SITE_URL}/confessions`, changeFrequency: "daily", priority: 0.9 },
    { url: `${SITE_URL}/connections`, changeFrequency: "monthly", priority: 0.9 },
    { url: `${SITE_URL}/lives`, changeFrequency: "daily", priority: 0.8 },
    { url: `${SITE_URL}/join`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/terms`, changeFrequency: "yearly", priority: 0.2 },
    { url: `${SITE_URL}/privacy`, changeFrequency: "yearly", priority: 0.2 },
  ];

  const topics = await fetchPublicTopics();
  for (const t of topics?.topics ?? []) {
    entries.push({ url: `${SITE_URL}/topics/${t.id}`, changeFrequency: "daily", priority: 0.6 });
  }

  const places = await fetchPublicPlaces();
  for (const p of places?.places ?? []) {
    entries.push({ url: `${SITE_URL}/confessions/${p.id}`, changeFrequency: "daily", priority: 0.7 });
  }

  const guides = publishedGuides();
  if (guides.length) entries.push({ url: `${SITE_URL}/guides`, changeFrequency: "weekly", priority: 0.6 });
  for (const g of guides) {
    entries.push({ url: `${SITE_URL}/guides/${g.slug}`, lastModified: new Date(g.date), changeFrequency: "monthly", priority: 0.6 });
  }

  const first = await fetchSitemap(0);
  if (!first) return entries;

  const pages = [first];
  for (let p = 1; p < Math.min(first.pages, MAX_PAGES); p++) {
    const next = await fetchSitemap(p);
    if (next) pages.push(next);
  }

  for (const page of pages) {
    for (const item of page.items) {
      entries.push({
        url: `${SITE_URL}/drop/${item.id}`,
        // Sitemaps need a time zone on every date; older backends send naive UTC strings.
        lastModified: new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(item.lastmod) ? item.lastmod : `${item.lastmod}Z`),
        changeFrequency: "weekly",
        priority: 0.6,
      });
    }
  }
  return entries;
}
