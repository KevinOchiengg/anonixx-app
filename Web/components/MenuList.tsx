import Link from "next/link";
import { ChevronRight, type LucideIcon } from "lucide-react";

export type MenuItem = { href: string; Icon: LucideIcon; title: string; sub?: string; tone?: "gold" | "rose" };

/** A card of menu rows: icon tile, title, optional line, chevron. Falsy items are skipped. */
export default function MenuList({ title, items }: { title?: string; items: (MenuItem | false | null | undefined)[] }) {
  const rows = items.filter(Boolean) as MenuItem[];
  if (!rows.length) return null;
  return (
    <>
      {title ? <h2 className="sec">{title}</h2> : null}
      <ul className="rows links">
        {rows.map(({ href, Icon, title: t, sub, tone }) => (
          <li key={href}>
            <Link href={href} className="row-item">
              <span className={`ibox${tone ? ` ${tone}` : ""}`}><Icon size={18} strokeWidth={2} aria-hidden /></span>
              <span className="grow"><b>{t}</b>{sub ? <small>{sub}</small> : null}</span>
              <ChevronRight className="row-chev" size={18} strokeWidth={2} aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
