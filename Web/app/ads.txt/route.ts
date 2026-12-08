// Authorises Google AdSense to sell this site's ad space (IAB ads.txt).
const CLIENT = process.env.NEXT_PUBLIC_ADSENSE_CLIENT || "";

export const dynamic = "force-static";

export function GET() {
  const pub = CLIENT.replace(/^ca-/, "");
  const body = pub ? `google.com, ${pub}, DIRECT, f08c47fec0942fa0\n` : "";
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=86400" } });
}
