import SiteFooter from "./SiteFooter";
import SiteHeader from "./SiteHeader";

export type LegalDoc = { title: string; updated: string; sections: { h: string; p: string }[] };

export function Legal({ doc, children }: { doc: LegalDoc; children?: React.ReactNode }) {
  return (
    <>
    <SiteHeader />
    <main className="page legal">
      <a href="/" className="back">← Back</a>
      <h1>{doc.title}</h1>
      <p className="muted">{doc.updated}</p>
      {doc.sections.map((s) => (
        <section key={s.h}>
          <h2>{s.h}</h2>
          <p>{s.p}</p>
        </section>
      ))}
      {children}
    </main>
    <SiteFooter />
    </>
  );
}
