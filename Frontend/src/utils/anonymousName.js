/** Anonymous name format (same as the backend): 3–30 English letters; - and _ only between letters. */
const WORD = '[a-zA-Z]+(?:[_-][a-zA-Z]+)*';

// Single spaces between words ("Sweet Spot"); total length 3-30.
export const ANONYMOUS_NAME_RE = new RegExp(`^(?=.{3,30}$)${WORD}(?: ${WORD})*$`);

// Collapse runs of spaces so "Sweet   Spot" becomes "Sweet Spot" while typing.
export const normalizeNameSpaces = (v) => v.replace(/ {2,}/g, ' ');

export const ANONYMOUS_NAME_HINT =
  'Letters only, 3–30 characters. Spaces, - and _ go between words.';
