// The Anonixx logo: the "anonixx" wordmark with a coral i-dot, and the padlock "a" icon.
export const WORDMARK_VIEWBOX = "-2 1 260 63";
export const WORDMARK_RATIO = 260 / 63;
const LETTERS = "M38.25 23.5 V60 M48 23.5 H56 C62 23.5 65 27 65 33 V60 M129 60 V23.5 M129 37 C129 28 135 23.5 143 23.5 C151 23.5 157 28 157 37 V60 M173 23.5 V60 M187 23.5 L214 60 M214 23.5 L187 60 M226 23.5 L253 60 M253 23.5 L226 60";
const CORAL = "#FF634A";

export function wordmark(height: number, ink = "#FFFFFF") {
  return (
    <svg width={Math.round(height * WORDMARK_RATIO)} height={height} viewBox={WORDMARK_VIEWBOX} role="img" aria-label="Anonixx">
      <g fill="none" stroke={ink} strokeWidth={7} strokeLinejoin="round">
        <circle cx={20} cy={41.75} r={18.25} />
        <circle cx={98} cy={41.75} r={18.25} />
        <path d={LETTERS} />
      </g>
      <circle cx={173} cy={8} r={6} fill={CORAL} />
    </svg>
  );
}

export function Wordmark({ height = 16, ink }: { height?: number; ink?: string }) {
  return wordmark(height, ink);
}
