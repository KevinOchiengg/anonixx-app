import type { FeedAd } from "./api";

/**
 * The ad for a feed slot (app twin: Frontend/src/utils/adPick.js). One about what the drop before it
 * is about wins; otherwise the least shown everyday ad, in the server's order. Context-only ads (adult
 * offers, interests the viewer hasn't shown) need a matching drop. When the gap isn't calm, only an
 * adult offer that matches the drop fits. `needMatch` (a moment of interest) takes matching ads only.
 */
export function pickAd(ads: FeedAd[], context: string[], shown: Map<string, number>, calm: boolean, needMatch = false): FeedAd | null {
  const about = new Set(context);
  let best: FeedAd | null = null;
  let bestScore = -Infinity;
  for (const a of ads) {
    const hits = (a.interests || []).filter((i) => about.has(i)).length;
    if ((needMatch || a.context_only || a.adult) && !hits) continue;
    if (!calm && !(a.adult && hits)) continue;
    const score = hits * 10 - (shown.get(a.id) || 0);
    if (score > bestScore) { best = a; bestScore = score; }
  }
  return best;
}
