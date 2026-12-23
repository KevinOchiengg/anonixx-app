"use client";
/** The body of a text-only confession in the feed: category label, headline (the opening
 * line), the confession and compact facts. Link Up adds the Knock (coins only on Let In);
 * comments stay on the slide's rail. "Read the rest"
 * expands the text in place (it scrolls inside the card) and "Show less" folds it back. The slide around
 * it (rail, gestures, menus) stays in Slide.tsx. Same design as the app's ConfessionCard.jsx. */
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Post } from "@/lib/api";
import { CATEGORIES, categoryOf, linkUpFacts, splitConfession, type Category, type Fact } from "@/lib/confession";
import { hasMarks, Marks, parseMarks, plainOf } from "@/lib/captionMarks";
import { Sparkles, VenusAndMars } from "lucide-react";
import KnockLabel from "./KnockLabel";

function CategoryIcon({ c }: { c: Category }) {
  const p = { strokeWidth: 2, "aria-hidden": true } as const;
  if (c === "linkup") return <VenusAndMars {...p} />;
  return <Sparkles {...p} />;
}

export function CategoryLabel({ c }: { c: Category }) {
  return <span className="cc-label"><CategoryIcon c={c} />{CATEGORIES[c].label}</span>;
}

/** Knock CTA. Cost and refund terms are shown in the confirmation step. */
export function KnockCta({ name, onClick }: { name: string | null; onClick: () => void }) {
  return (
    <button type="button" className="cc-knock" onClick={onClick} aria-label={`Knock on ${name || "their"} door`}>
      <KnockLabel name={name} />
    </button>
  );
}

function Chips({ facts, extra }: { facts: Fact[]; extra?: React.ReactNode }) {
  if (!facts.length && !extra) return null;
  return (
    <div className="cc-chips">
      {facts.map((f) => <span key={f.text} className={f.hot ? "hot" : undefined}>{f.text}</span>)}
      {extra}
    </div>
  );
}

type Props = {
  post: Post;
  headline?: boolean;          // the drop page's main post: headline is the page's h1
  fontStyle?: React.CSSProperties;
  onKnock: () => void;
  extend?: React.ReactNode;    // the owner's "+12h" button
};

function ConfessionCard({ post, headline, fontStyle, onKnock, extend }: Props) {
  const cat = categoryOf(post);
  const meta = CATEGORIES[cat];
  // Admin text with *bold* / _italic_: the whole text as written, no automatic headline.
  const segs = useMemo(() => (post.is_admin_drop && hasMarks(post.content) ? parseMarks(post.content) : null), [post.is_admin_drop, post.content]);
  const { head, body } = useMemo(() => (segs ? { head: "", body: plainOf(segs) } : splitConfession(post.content)), [post.content, segs]);
  const facts = useMemo(
    () => (cat === "linkup" ? linkUpFacts(post.hookup, post.live_until) : []),
    [cat, post.hookup, post.live_until],
  );
  // "Read the rest" shows only when the clamp actually cut something.
  const copyRef = useRef<HTMLDivElement>(null);
  const [cut, setCut] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => { setOpen(false); }, [post.id]);
  useLayoutEffect(() => {
    const el = copyRef.current;
    if (!el || open) return;
    const check = () => setCut([...el.querySelectorAll<HTMLElement>(".cc-head, .cc-body")].some((n) => n.scrollHeight > n.clientHeight + 2));
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [head, body, open]);
  function toggle() {
    if (open && copyRef.current) copyRef.current.scrollTop = 0;
    setOpen((o) => !o);
  }
  const canKnock = cat === "linkup" && !post.is_own_post && !post.is_admin_drop;
  const Head = headline ? "h1" : "p";

  return (
    <div className={`cc cc-${cat}`} style={{ "--cc-tint": meta.tint } as React.CSSProperties}>
      {/* Plain confessions need no label; a Hookup says so, since it can be Knocked on. */}
      {cat === "linkup" ? <CategoryLabel c={cat} /> : null}
      <div className={`cc-copy${open ? " open" : ""}`} ref={copyRef} id={`cc-${post.id}`}>
        {head ? <Head className={`cc-head${body ? "" : " solo"}`} style={fontStyle}>{head}</Head> : null}
        {body ? (headline && !head ? <h1 className={`cc-body lead${segs ? "" : " plain"}`}>{segs ? <Marks segs={segs} /> : body}</h1> : <p className={`cc-body${head ? "" : " lead"}${segs ? "" : " plain"}`}>{segs ? <Marks segs={segs} /> : body}</p>) : null}
      </div>
      {cut || open ? (
        <button type="button" className="cc-more" onClick={toggle} aria-expanded={open} aria-controls={`cc-${post.id}`}>
          {open ? "Show less" : "Read the rest"}
        </button>
      ) : null}
      <Chips
        facts={facts}
        extra={<>{extend}{cat === "linkup" && post.linkup_count ? <span>{post.linkup_count} linked up</span> : null}</>}
      />
      {canKnock ? <KnockCta name={post.anonymous_name} onClick={onKnock} /> : null}
    </div>
  );
}

export default memo(ConfessionCard);

/** The same card in flow and scaled down: the composers' live preview of how it reads in the feed. */
export function ConfessionPreview({ category, text, facts = [], name, placeholder, right }: {
  category: Category; text: string; facts?: Fact[]; name?: string | null; placeholder?: string; right?: React.ReactNode;
}) {
  const { head, body } = splitConfession(text);
  return (
    <div className={`cc cc-preview cc-${category}`} style={{ "--cc-tint": CATEGORIES[category].tint } as React.CSSProperties} aria-live="polite">
      <div className="cc-preview-top"><CategoryLabel c={category} />{right}</div>
      <div className="cc-copy">
        {head ? <p className={`cc-head${body ? "" : " solo"}`}>{head}</p> : null}
        {body ? <p className={`cc-body${head ? "" : " lead"}`}>{body}</p> : null}
        {!head && !body ? <p className="cc-body cc-empty">{placeholder || "Your confession shows here as you write."}</p> : null}
      </div>
      <Chips facts={facts} />
      {name ? <span className="cc-by">{name} · just now</span> : null}
    </div>
  );
}
