/** "KES 2,499" for an ad's price; whole amounts drop the cents. Web twin: Web/lib/price.ts. */
export function formatPrice(price, currency) {
  if (price == null || !Number.isFinite(price)) return '';
  const fixed = price % 1 ? price.toFixed(2) : String(Math.round(price));
  const [whole, cents] = fixed.split('.');
  return `${currency || 'USD'} ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${cents ? `.${cents}` : ''}`;
}
