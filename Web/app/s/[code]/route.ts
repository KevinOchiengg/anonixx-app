import { API_URL } from "@/lib/api";

/** Short links from our social pages: /s/<code> opens the drop that was posted (codes are made in
 * Backend/app/services/social_links.py). The short ones in BIO are the bio links, one for each of our pages. */

const BIO: Record<string, { path: string; source: string }> = {
  ig: { path: "/", source: "instagram" },
  tt: { path: "/", source: "tiktok" },
  x: { path: "/", source: "x" },
  tg: { path: "/", source: "telegram" },
  cl: { path: "/", source: "clapper" },
};
const LOOKUP_MS = 15_000;

function go(path: string, tags?: Record<string, string>) {
  const location = tags ? `${path}?${new URLSearchParams(tags)}` : path;
  return new Response(null, {
    status: 307,
    headers: { Location: location, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}

export async function GET(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  const code = (await params).code.toLowerCase();
  const bio = Object.hasOwn(BIO, code) ? BIO[code] : null;
  if (bio) return go(bio.path, { utm_source: bio.source, utm_medium: "bio", utm_campaign: "bio" });
  if (!/^[a-z0-9]{3,12}$/.test(code)) return go("/");

  try {
    const res = await fetch(`${API_URL}/public/links/${code}`, {
      next: { revalidate: 86_400 }, signal: AbortSignal.timeout(LOOKUP_MS),
    });
    if (res.ok) {
      const link = (await res.json()) as { drop_id: string; platform: string };
      return go(`/drop/${link.drop_id}`, { utm_source: link.platform, utm_medium: "post", utm_campaign: code });
    }
  } catch { /* API asleep or unreachable: the feed is better than an error */ }
  return go("/");
}
