/** Anonymous name format (same as the backend): 3–30 characters with a letter; - and _ only between letters, numbers or emoji. */
const codePointRange = (start, end) =>
  String.fromCodePoint(start) + '-' + String.fromCodePoint(end);

const EMOJI_RANGES = [
  [0x1f300, 0x1faff], // symbols & pictographs (incl. extended-A)
  [0x2600, 0x27bf],   // misc symbols & dingbats
  [0x1f1e6, 0x1f1ff], // regional indicators (flag emoji)
]
  .map(([start, end]) => codePointRange(start, end))
  .join('');

// Variation selector-16 + zero-width joiner — needed for compound emoji
// (flags, skin-tone modifiers, family emoji) to render as one glyph.
const JOINERS = String.fromCodePoint(0xfe0f) + String.fromCodePoint(0x200d);

const CHARS = `[a-zA-Z0-9${EMOJI_RANGES}${JOINERS}]`;
const WORD = `${CHARS}+(?:[_\\-]${CHARS}+)*`;

// Single spaces between words ("Sweet Spot"); total length 3-30; at least one letter.
export const ANONYMOUS_NAME_RE = new RegExp(
  `^(?=.{3,30}$)(?=.*[a-zA-Z])${WORD}(?: ${WORD})*$`,
  'u'
);

// Collapse runs of spaces so "Sweet   Spot" becomes "Sweet Spot" while typing.
export const normalizeNameSpaces = (v) => v.replace(/ {2,}/g, ' ');

export const ANONYMOUS_NAME_HINT =
  '3–30 characters with at least one letter. Dashes and underscores only between letters or numbers.';
