import { fetchPublicDrop, teaser, type Post } from "@/lib/api";
import sharp from "sharp";
import { BLUR, blurredDropCard, ogCard, oneAtATime } from "@/lib/ogCard";

// A drop's card never changes, so each one is built once a week at most (sharp is the site's heaviest work).
export const revalidate = 604800;
// None at build time; each is built on its first visit, then cached (without this, every visit renders).
export async function generateStaticParams() { return []; }

const FETCH_TIMEOUT_MS = 5000;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

async function fetchImage(url: string): Promise<Buffer | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok || !res.headers.get("content-type")?.startsWith("image/")) return null;
    if (Number(res.headers.get("content-length") || 0) > MAX_IMAGE_BYTES) {
      await res.body?.cancel();
      return null;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > MAX_IMAGE_BYTES ? null : buf;
  } catch {
    return null;
  }
}

// The card as a JPEG: about a quarter of the PNG's size, so it loads fast on mobile data.
async function asJpeg(res: Response): Promise<Response> {
  const jpg = await sharp(Buffer.from(await res.arrayBuffer())).jpeg({ quality: 80, mozjpeg: true }).toBuffer();
  return new Response(new Uint8Array(jpg), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=2592000" },
  });
}

// Every drop shares as a blurred card, so no platform shows (or flags) what it says or shows.
// Restricted (18+) or missing drops get the plain site card.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const drop = await fetchPublicDrop(id);
  return oneAtATime(async () => (drop && !drop.restricted ? render(drop.post) : asJpeg(await ogCard(null))));
}

async function render(post: Post): Promise<Response> {
  // The square card shows the words in type too big to blur away, so it is never used here.
  const card = post.card_image_url?.includes("/drop_teasers/") ? null : post.card_image_url;
  const media = card || post.cover_url || post.image_url || post.images?.[0];
  const image = media ? await fetchImage(media) : null;
  if (image) return asJpeg(await blurredDropCard(image, BLUR.media));

  const text = Buffer.from(await (await ogCard(teaser(post.content, 160) || null)).arrayBuffer());
  return asJpeg(await blurredDropCard(text, BLUR.text));
}
