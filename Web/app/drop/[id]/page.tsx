import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Feed from "@/components/Feed";
import RestrictedDrop from "@/components/RestrictedDrop";
import { fetchPublicDrop, isThinDrop, SITE_URL, teaser, type Post } from "@/lib/api";

export const revalidate = 3600;
// None at build time; each is built on its first visit, then cached (without this, every visit renders).
export async function generateStaticParams() { return []; }

type Params = { params: Promise<{ id: string }> };

/** What a drop with no text is called in search results: says whether it's a photo, video or voice note. */
function untitledName(post: Post) {
  const kind = post.media_type === "video" ? "video " : post.media_type === "voice" ? "voice "
    : post.media_type === "image" || post.images?.length ? "photo " : "";
  return `Anonymous ${kind}confession`;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params;
  const drop = await fetchPublicDrop(id);
  if (!drop) return { title: "Not found", robots: { index: false } };

  if (drop.restricted) {
    return { title: "Adults only", robots: { index: false, follow: false } };
  }

  const { post } = drop;
  const untitled = untitledName(post);
  const description = teaser(post.content) || `${untitled} on Anonixx.`;
  const quote = teaser(post.content, 48);
  const title = quote ? `“${quote}”` : untitled;
  // Link previews never show the drop: the same title everywhere, a blurred card, no description.
  const share = {
    title: "This stays between us | Anonixx",
    // A blank, not empty: an empty one is dropped and apps fall back to the page description (the drop text).
    description: " ",
    image: `${SITE_URL}/og/drop/${id}`,
  };

  return {
    title,
    description,
    alternates: { canonical: `${SITE_URL}/drop/${id}` },
    // Short drops nobody has reacted to are thin pages: keep them out of the index, keep links followed.
    ...(isThinDrop(post) || post.kind === "hookup" ? { robots: { index: false, follow: true } } : {}),
    openGraph: {
      type: "article",
      title: share.title,
      description: share.description,
      url: `${SITE_URL}/drop/${id}`,
      publishedTime: post.created_at,
      images: [{ url: share.image, width: 1200, height: 630 }],
    },
    twitter: { card: "summary_large_image", title: share.title, description: share.description, images: [share.image] },
  };
}

export default async function DropPage({ params }: Params) {
  const { id } = await params;
  const drop = await fetchPublicDrop(id);
  if (!drop) notFound();

  if (drop.restricted) return <RestrictedDrop id={id} />;

  const { post } = drop;
  const untitled = untitledName(post);
  const org = { "@type": "Organization", name: "Anonixx", url: SITE_URL, logo: `${SITE_URL}/icon.png` };

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SocialMediaPosting",
    headline: teaser(post.content, 110) || untitled,
    articleBody: post.content,
    datePublished: post.created_at,
    url: `${SITE_URL}/drop/${post.id}`,
    author: post.is_admin_drop ? org : { "@type": "Person", name: post.anonymous_name || "Anonymous" },
    publisher: org,
    interactionStatistic: [
      { "@type": "InteractionCounter", interactionType: "https://schema.org/LikeAction", userInteractionCount: post.likes_count },
      { "@type": "InteractionCounter", interactionType: "https://schema.org/CommentAction", userInteractionCount: post.thread_count },
    ],
    ...(post.card_image_url ? { image: post.card_image_url } : {}),
  };
  // Video drops also describe the video itself, so they can show up in Google's video results.
  const thumb = post.cover_url || post.card_image_url;
  const videoLd = post.media_type === "video" && post.video_url && thumb ? {
    "@context": "https://schema.org",
    "@type": "VideoObject",
    name: teaser(post.content, 100) || `${untitled} on Anonixx`,
    description: teaser(post.content) || "An anonymous video confession on Anonixx.",
    thumbnailUrl: [thumb],
    uploadDate: post.created_at,
    contentUrl: post.video_url,
    embedUrl: `${SITE_URL}/drop/${post.id}`,
    publisher: org,
  } : null;

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      {videoLd ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(videoLd) }} /> : null}
      {/* The drop's own text is the page's h1 (Slide headline); a drop with no text still needs one. */}
      {post.content?.trim() ? null : <h1 className="sr-only">{untitled} on Anonixx</h1>}
      {/* Only this drop is server-rendered; the rest of the feed loads in the browser. */}
      <Feed initialPosts={[post]} initialCursor={null} startId={post.id} fillAfterStart />
    </>
  );
}
