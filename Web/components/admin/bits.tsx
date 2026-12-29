"use client";
import { useEffect, useRef, useState } from "react";

export const fmtDate = (iso?: string | null) => (iso ? new Date(iso).toLocaleString() : "—");

/** The time right now in a user's zone, e.g. "2:14 am", or null if unknown. */
export function theirTime(tz?: string | null): string | null {
  if (!tz) return null;
  try { return new Date().toLocaleTimeString(undefined, { timeZone: tz, hour: "numeric", minute: "2-digit" }); } catch { return null; }
}

/** Brings the list a pager belongs to back into view, from its first item. */
export function scrollListTop(pager: HTMLElement | null) {
  pager?.parentElement?.scrollIntoView({ block: "start", behavior: "smooth" });
}

export function Pager({
  skip, limit, total, onSkip,
}: { skip: number; limit: number; total: number; onSkip: (n: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  const page = Math.floor(skip / limit) + 1;
  const [draft, setDraft] = useState(String(page));
  const self = useRef<HTMLDivElement>(null);
  useEffect(() => setDraft(String(page)), [page]);
  if (total <= limit) return null;
  const go = (p: number) => {
    const to = Math.min(pages, Math.max(1, p));
    if (to === page) return;
    onSkip((to - 1) * limit);
    scrollListTop(self.current);
  };
  const jump = () => { const n = parseInt(draft, 10); if (n) go(n); else setDraft(String(page)); };
  return (
    <div className="adm-pager" ref={self}>
      <button className="adm-btn" disabled={page <= 1} onClick={() => go(1)} aria-label="First page">«</button>
      <button className="adm-btn" disabled={page <= 1} onClick={() => go(page - 1)}>← Prev</button>
      <span className="muted">
        Page <input className="adm-input adm-page" inputMode="numeric" value={draft} aria-label="Page"
          onChange={(e) => setDraft(e.target.value.replace(/\D/g, ""))} onBlur={jump}
          onKeyDown={(e) => { if (e.key === "Enter") jump(); }} /> of {pages.toLocaleString()} · {(skip + 1).toLocaleString()}–{Math.min(skip + limit, total).toLocaleString()} of {total.toLocaleString()}
      </span>
      <button className="adm-btn" disabled={page >= pages} onClick={() => go(page + 1)}>Next →</button>
      <button className="adm-btn" disabled={page >= pages} onClick={() => go(pages)} aria-label="Last page">»</button>
    </div>
  );
}

export function Tabs<T extends string>({
  value, options, onChange, counts, labels,
}: { value: T; options: readonly T[]; onChange: (v: T) => void; counts?: Partial<Record<T, number | undefined>>; labels?: Partial<Record<T, string>> }) {
  return (
    <div className="adm-tabs" role="tablist">
      {options.map((o) => {
        const n = counts?.[o];
        return (
          <button key={o} type="button" role="tab" aria-selected={o === value} className={o === value ? "on" : ""} onClick={() => onChange(o)}>
            {labels?.[o] ?? o}{n ? <em>{n > 99 ? "99+" : n}</em> : null}
          </button>
        );
      })}
    </div>
  );
}

/** Page title with a one-line explanation and an optional action on the right. */
export function PageHead({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="adm-pagehead">
      <div>
        <h2 className="adm-serif">{title}</h2>
        {sub ? <p>{sub}</p> : null}
      </div>
      {children}
    </div>
  );
}

/** Empty list: a calm "nothing to do" instead of a blank space. */
export function AllClear({ text = "Nothing waiting. All clear." }: { text?: string }) {
  return (
    <div className="adm-allclear" role="status">
      <span aria-hidden>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
      </span>
      <p>{text}</p>
    </div>
  );
}

/** Tab state kept in ?tab=, so a link can open a tab directly. */
export function useTab<T extends string>(options: readonly T[]): [T, (v: T) => void] {
  const [tab, setTab] = useState<T>(options[0]);
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab") as T | null;
    if (t && options.includes(t)) setTab(t);
  }, [options]);
  const pick = (v: T) => {
    setTab(v);
    const u = new URL(window.location.href);
    if (v === options[0]) u.searchParams.delete("tab"); else u.searchParams.set("tab", v);
    window.history.replaceState(null, "", u);
  };
  return [tab, pick];
}

export function Badge({ children, tone }: { children: React.ReactNode; tone?: "ok" | "bad" | "warn" }) {
  return <span className={`adm-badge${tone ? ` ${tone}` : ""}`}>{children}</span>;
}

/** Long lists stay short: the top `size` rows, then "Show all" opens search and pages of `page`.
 * Returns the rows to draw and the controls to put under them (null when the list is short). */
export function usePaged<T>(items: T[], { size = 8, page = 20, text }: { size?: number; page?: number; text?: (x: T) => string } = {}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const n = items.length;
  useEffect(() => { setAt(0); }, [q, n]);
  const term = q.trim().toLowerCase();
  const list = term && text ? items.filter((x) => text(x).toLowerCase().includes(term)) : items;
  const rows = open ? list.slice(at, at + page) : items.slice(0, size);
  const tools = n <= size ? null : !open ? (
    <div className="adm-more"><button type="button" className="adm-btn" onClick={() => setOpen(true)}>Show all {n.toLocaleString()}</button></div>
  ) : (
    <div className="adm-more">
      {text ? <input className="adm-input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search this list" aria-label="Search this list" /> : null}
      <button type="button" className="adm-btn" disabled={at <= 0} onClick={(e) => { setAt(Math.max(0, at - page)); scrollListTop(e.currentTarget.parentElement); }} aria-label="Previous page">←</button>
      <span className="muted small">{list.length ? `${at + 1}–${Math.min(at + page, list.length)} of ${list.length.toLocaleString()}` : "No matches"}</span>
      <button type="button" className="adm-btn" disabled={at + page >= list.length} onClick={(e) => { setAt(at + page); scrollListTop(e.currentTarget.parentElement); }} aria-label="Next page">→</button>
      <button type="button" className="adm-linkbtn small" onClick={() => { setOpen(false); setQ(""); setAt(0); }}>Show less</button>
    </div>
  );
  return { rows, tools };
}

export const kindLabel = (kind?: string | null) => (kind === "hookup" ? "Hookup" : "Confession");
