/** Admin caption formatting: *bold* and _italic_ (same rules as Web/lib/captionMarks.tsx).
 * Only admin drops render it; elsewhere the marks are stripped. */
// Markers count only at word edges, so snake_case or 2*3*4 stay as typed.
const MARK = /(?<!\w)\*([^*\n]+)\*(?!\w)|(?<!\w)_([^_\n]+)_(?!\w)/g;

export const hasMarks = (text) => !!text && new RegExp(MARK.source).test(text);

export function parseMarks(text) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(MARK)) {
    if (m.index > last) out.push({ t: text.slice(last, m.index) });
    out.push(m[1] !== undefined ? { t: m[1], b: true } : { t: m[2], i: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ t: text.slice(last) });
  return out;
}

export const plainOf = (segs) => segs.map((s) => s.t).join('');

export const stripMarks = (text) => (text || '').replace(MARK, (_m, b, i) => b ?? i);

/** The first `len` characters of the plain text, keeping each piece's style. */
export function sliceSegs(segs, len) {
  const out = [];
  let left = len;
  for (const s of segs) {
    if (left <= 0) break;
    out.push({ ...s, t: s.t.slice(0, left) });
    left -= s.t.length;
  }
  return out;
}
