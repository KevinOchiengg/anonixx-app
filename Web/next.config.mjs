// Hosts next/image may load uploaded media from. Anything not listed is refused (HTTP 400
// from /_next/image), which shows as a blank frame where the photo should be.
//  - NEXT_PUBLIC_MEDIA_HOST: a custom domain on the R2 bucket, if one is connected later
//    (must match the backend's R2_PUBLIC_URL host).
//  - *.r2.dev: the bucket's public r2.dev address, which R2_PUBLIC_URL uses today.
//  - *.cloudflarestream.com: Stream thumbnails, used as video covers once Stream is on.
const MEDIA_HOST = process.env.NEXT_PUBLIC_MEDIA_HOST;

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  cacheMaxMemorySize: 16 * 1024 * 1024,
  // Admin pages merged into others; old links (alerts, bookmarks) still land.
  async redirects() {
    return [
      { source: "/og", destination: "/share-2026-12.jpg", permanent: false },   // older shares; same file as lib/siteCard.ts
      { source: "/admin/kanban", destination: "/admin/refunds?tab=board", permanent: false },
      { source: "/admin/deception-reports", destination: "/admin/moderation?tab=deception", permanent: false },
      { source: "/admin/health", destination: "/admin/alerts?tab=health", permanent: false },
      { source: "/admin/calendar", destination: "/admin/post", permanent: false },
    ];
  },
  images: {
    // Serve media straight from R2/Stream; uploads are already compressed.
    unoptimized: true,
    remotePatterns: [
      ...(MEDIA_HOST ? [{ protocol: "https", hostname: MEDIA_HOST }] : []),
      { protocol: "https", hostname: "**.r2.dev" },
      { protocol: "https", hostname: "**.cloudflarestream.com" },
      { protocol: "https", hostname: "**.tenor.com" },
    ],
  },
};

export default nextConfig;
