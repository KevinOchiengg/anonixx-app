"use client";
// Sign up to advertise: who you are, then your ID (individuals) or registration (businesses).
// A person checks it before the first ad. App twin: Frontend/src/screens/ads/AdsAccount.jsx.
import { useState } from "react";
import { ShieldCheck, Upload } from "lucide-react";
import { api } from "@/lib/api";
import { uploadFile } from "@/lib/upload";
import type { Advertiser, Rules } from "@/lib/adsManager";

type Props = { rules: Rules; advertiser: Advertiser | null; onSaved: (a: Advertiser) => void };

export default function AccountForm({ rules, advertiser, onSaved }: Props) {
  const [kind, setKind] = useState<Advertiser["kind"]>(advertiser?.kind || "business");
  const [f, setF] = useState({
    name: advertiser?.name || "", category: advertiser?.category || "", country: advertiser?.country || "",
    email: advertiser?.email || "", phone: advertiser?.phone || "", website: advertiser?.website || "", reg_number: advertiser?.reg_number || "",
  });
  const [logo, setLogo] = useState<File | null>(null);
  const [doc, setDoc] = useState<File | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const put = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const cats = rules.categories.filter((c) => kind === "business" || c.individual);
  const needsDoc = !advertiser?.has_document || advertiser.status === "rejected";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (needsDoc && !doc) return setError(kind === "business" ? "Add your registration certificate or ID." : "Add a photo of your ID.");
    try {
      let logo_url = advertiser?.logo_url || null;
      if (logo) { setBusy("Uploading logo…"); logo_url = await uploadFile(logo, "image"); }
      setBusy("Saving…");
      const r = await api<{ advertiser: Advertiser }>("/ads-manager/advertiser", {
        body: { kind, ...f, website: f.website.trim() || null, reg_number: f.reg_number.trim() || null, logo_url },
      });
      if (doc) {
        setBusy("Uploading document…");
        const form = new FormData();
        form.append("file", doc);
        await api("/ads-manager/advertiser/document", { body: form });
      }
      onSaved({ ...r.advertiser, has_document: true, status: "pending" });
    } catch (e2) {
      setError((e2 as Error).message);
    } finally {
      setBusy("");
    }
  }

  return (
    <form className="am-card am-form" onSubmit={save}>
      <div className="am-head">
        <span className="am-ic"><ShieldCheck size={20} strokeWidth={2} /></span>
        <div>
          <h3>Get verified</h3>
          <p className="muted small">A person checks every advertiser before their first ad. Usually within a day.</p>
        </div>
      </div>
      {advertiser?.status === "rejected" && advertiser.note ? <p className="am-note bad">{advertiser.note}</p> : null}

      <div className="am-seg" role="group" aria-label="Advertising as">
        <button type="button" className={kind === "business" ? "on" : ""} onClick={() => setKind("business")}>Business</button>
        <button type="button" className={kind === "individual" ? "on" : ""} onClick={() => { setKind("individual"); if (!rules.categories.find((c) => c.id === f.category)?.individual) put("category", ""); }}>Individual</button>
      </div>
      <p className="muted small">{kind === "business" ? "A shop, brand, venue or service." : "Creators and freelancers: DJs, photographers, makeup artists, trainers, tutors."}</p>

      <label className="field">{kind === "business" ? "Business name" : "Name people know you by"}
        <input required maxLength={60} value={f.name} onChange={(e) => put("name", e.target.value)} />
      </label>
      <label className="field">Category
        <select required value={f.category} onChange={(e) => put("category", e.target.value)}>
          <option value="">Pick one</option>
          {cats.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      </label>
      <div className="am-two">
        <label className="field">Country<input required maxLength={60} value={f.country} onChange={(e) => put("country", e.target.value)} /></label>
        <label className="field">Phone<input required type="tel" maxLength={20} value={f.phone} onChange={(e) => put("phone", e.target.value)} /></label>
      </div>
      <label className="field">Email for receipts<input required type="email" maxLength={120} value={f.email} onChange={(e) => put("email", e.target.value)} /></label>
      <label className="field">Website or page {kind === "individual" ? <span className="muted">(optional)</span> : null}
        <input type="url" placeholder="https://…" maxLength={300} value={f.website} onChange={(e) => put("website", e.target.value)} />
      </label>
      {kind === "business" ? (
        <label className="field">Registration number <span className="muted">(if no website)</span>
          <input maxLength={60} value={f.reg_number} onChange={(e) => put("reg_number", e.target.value)} />
        </label>
      ) : null}

      <div className="am-two">
        <label className="am-file">
          <input type="file" accept="image/*" onChange={(e) => setLogo(e.target.files?.[0] || null)} />
          <Upload size={16} strokeWidth={2} /> {logo ? logo.name : "Logo or photo (optional)"}
        </label>
        <label className="am-file">
          <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setDoc(e.target.files?.[0] || null)} />
          <Upload size={16} strokeWidth={2} /> {doc ? doc.name : needsDoc ? (kind === "business" ? "Registration or ID" : "Photo of your ID") : "Replace document"}
        </label>
      </div>
      <p className="muted small">Your document is private: only Anonixx sees it, and it&apos;s deleted 30 days after we decide.</p>

      {error ? <p className="err">{error}</p> : null}
      <button className="btn" disabled={!!busy}>{busy || (advertiser ? "Send again" : "Send for verification")}</button>
    </form>
  );
}
