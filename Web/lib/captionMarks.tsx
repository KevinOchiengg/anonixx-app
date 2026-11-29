/** Admin caption formatting: *bold* and _italic_ (same rules as the app's utils/captionMarks.js).
 * Only admin drops render it; everywhere plain text is wanted, the marks are stripped. */

export type Seg = { t: string; b?: boolean; i?: boolean };

// Markers count only at word edges, so snake_case or 2*3*4 stay as typed.
const MARK = /(?<!\w)\*([^*\n]+)\*(?!\w)|(?<!\w)_([^_\n]+)_(?!\w)/g;

export const hasMarks = (text?: string | null) => !!text && new RegExp(MARK.source).test(text);

export function parseMarks(text: string): Seg[] {
  const out: Seg[] = [];
  let last = 0;
  for (const m of text.matchAll(MARK)) {
    if (m.index! > last) out.push({ t: text.slice(last, m.index) });
    out.push(m[1] !== undefined ? { t: m[1], b: true } : { t: m[2], i: true });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push({ t: text.slice(last) });
  return out;
}

export const plainOf = (segs: Seg[]) => segs.map((s) => s.t).join("");

export const stripMarks = (text: string) => text.replace(MARK, (_m, b, i) => b ?? i);

/** The first `len` characters of the plain text, keeping each piece's style. */
export function sliceSegs(segs: Seg[], len: number): Seg[] {
  const out: Seg[] = [];
  let left = len;
  for (const s of segs) {
    if (left <= 0) break;
    out.push({ ...s, t: s.t.slice(0, left) });
    left -= s.t.length;
  }
  return out;
}

export function Marks({ segs }: { segs: Seg[] }) {
  return <>{segs.map((s, k) => (s.b ? <b key={k} className="mk-b">{s.t}</b> : s.i ? <i key={k} className="mk-i">{s.t}</i> : s.t))}</>;
}

/** The same pieces as DOM nodes, for measuring how much fits. */
export function appendSegs(el: HTMLElement, segs: Seg[]) {
  for (const s of segs) {
    if (!s.b && !s.i) { el.append(document.createTextNode(s.t)); continue; }
    const n = document.createElement(s.b ? "b" : "i");
    n.className = s.b ? "mk-b" : "mk-i";
    n.textContent = s.t;
    el.append(n);
  }
}
