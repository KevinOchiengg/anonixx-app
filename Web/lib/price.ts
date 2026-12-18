/** "KES 2,499" for an ad's price; whole amounts drop the cents. */
export function formatPrice(price?: number | null, currency?: string | null): string {
  if (price == null || !Number.isFinite(price)) return "";
  const n = price.toLocaleString("en-US", { minimumFractionDigits: price % 1 ? 2 : 0, maximumFractionDigits: 2 });
  return `${currency || "USD"} ${n}`;
}
