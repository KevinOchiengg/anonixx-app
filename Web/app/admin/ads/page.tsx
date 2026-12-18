"use client";
/* eslint-disable @next/next/no-img-element -- thumbnails from any host */
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Coins, ExternalLink, Eye, Megaphone, Pause, Pencil, Play, Plus, Trash2, X } from "lucide-react";
import { api } from "@/lib/api";
import { uploadFile } from "@/lib/upload";
import { Badge, fmtDate } from "@/components/admin/bits";
import AdPreview from "@/components/admin/AdPreview";
import AdResults from "@/components/ads/AdResults";
import AdTargeting, { hoursLabel, targetingBody, targetingFrom, type Interest, type Targeting } from "@/components/ads/AdTargeting";
import { askConfirm, askPrompt } from "@/lib/confirm";

type Ad = {
  id: string; title: string; media_url: string | null; media_type: string; cover_url?: string | null; link_url: string;
  cta?: string; shop?: string | null; price?: number | null; advertiser_name?: string | null; advertiser_avatar?: string | null; adult?: boolean;
  platforms?: string[]; countries?: string[]; starts_at?: string | null;
  ad_type: string; status: string; expires_at: string | null; created_at: string;
  active?: boolean; ended?: boolean; views?: number; taps?: number; likes?: number; hides?: number;
  comments?: number; shares?: number; tap_rate?: number;
  places?: string[]; place_labels?: Record<string, string>; interests?: string[];
  hours_start?: number | null; hours_end?: number | null;
  commission_pct?: number | null; currency?: string; earned?: number; per_1000?: number;
  approved_claims?: string[]; merchant_rules?: string;
};

type Draft = {
  title: string; advertiser_name: string; shop: string; price: string; link_url: string; cta: string; targeting: Targeting;
  starts_at: string; ends_at: string; web: boolean; app: boolean; adult: boolean;
  media_url: string | null; media_type: string; logo: string | null;
};

const TABS = ["all", "running", "paused", "ended"] as const;
type Tab = (typeof TABS)[number];

const local = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

const draftOf = (ad?: Ad): Draft => ({
  title: ad?.title || "", advertiser_name: ad?.advertiser_name || "", link_url: ad?.link_url || "", cta: ad?.cta || "",
  shop: ad?.shop || (ad?.ad_type === "affiliate" ? ad.advertiser_name || "" : ""), price: ad?.price != null ? String(ad.price) : "",
  targeting: targetingFrom(ad), starts_at: local(ad?.starts_at), ends_at: local(ad?.expires_at),
  web: !ad?.platforms?.length || ad.platforms.includes("web"), app: !ad?.platforms?.length || ad.platforms.includes("app"),
  adult: !!ad?.adult, media_url: ad?.media_url || null, media_type: ad?.media_type || "image", logo: ad?.advertiser_avatar || null,
});

const stateOf = (ad: Ad) => (ad.ended ? "ended" : ad.active ? "running" : "paused");
const TONE = { running: "ok", paused: "warn", ended: "bad" } as const;
const LABEL = { running: "Running", paused: "Paused", ended: "Ended" };
const money = (n: number, cur = "USD") => `${cur} ${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

const validLink = (url: string) => /^https:\/\/[^\s/]+\.[^\s]+$/.test(url.trim());

// Edits a running ad. New affiliate ads are made in the Post Studio.
function Editor({ ad, interests, onClose, onSaved }: { ad: Ad; interests: Interest[]; onClose: () => void; onSaved: () => void }) {
  const affiliate = ad.ad_type === "affiliate";
  const [f, setF] = useState<Draft>(() => draftOf(ad));
  const [file, setFile] = useState<File | null>(null);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setF((cur) => ({ ...cur, [k]: v }));

  // Local previews for picked files.
  const fileUrl = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  const logoUrl = useMemo(() => (logoFile ? URL.createObjectURL(logoFile) : null), [logoFile]);
  useEffect(() => () => { if (fileUrl) URL.revokeObjectURL(fileUrl); }, [fileUrl]);
  useEffect(() => () => { if (logoUrl) URL.revokeObjectURL(logoUrl); }, [logoUrl]);
  const fileType = file ? (file.type.startsWith("video/") ? "video" : file.type === "image/gif" ? "gif" : "image") : f.media_type;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!f.web && !f.app) return setErr("Pick the website, the app, or both.");
    setErr("");
    try {
      let media_url = f.media_url;
      let advertiser_avatar = f.logo;
      if (file) { setBusy("Uploading media…"); media_url = await uploadFile(file, fileType === "video" ? "video" : "image"); }
      if (logoFile) { setBusy("Uploading logo…"); advertiser_avatar = await uploadFile(logoFile, "image"); }
      setBusy("Saving…");
      const body = {
        title: f.title, link_url: f.link_url, cta: f.cta || null, adult: f.adult,
        ...(affiliate
          ? { shop: f.shop, price: Number(f.price) > 0 ? Number(f.price) : null, advertiser_name: null }
          : { advertiser_name: f.advertiser_name || null, advertiser_avatar }),
        media_url, media_type: fileType,
        platforms: [f.web && "web", f.app && "app"].filter(Boolean),
        ...targetingBody(f.targeting),
        starts_at: f.starts_at ? new Date(f.starts_at).toISOString() : null,
        ends_at: f.ends_at ? new Date(f.ends_at).toISOString() : null,
      };
      await api(`/ads/admin/${ad.id}`, { method: "PATCH", body });
      onSaved();
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="adm-modal" onClick={onClose}>
      <form className="ade-box" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <header className="ade-head">
          <b>Edit ad</b>
          <button type="button" className="adm-iconbtn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </header>

        <div className="ade-body">
          <div className="ade-form">
            <section>
              <h4>Media</h4>
              <label className="ade-drop">
                <input type="file" accept="image/*,video/*" onChange={(e) => setFile(e.target.files?.[0] || null)} />
                <span>{file ? file.name : f.media_url ? "Replace photo or video" : "Choose a photo or video"}</span>
                <small>Portrait (9:16) fills the screen best.</small>
              </label>
            </section>

            {affiliate ? (
              <section>
                <h4>Shop</h4>
                <div className="ade-row">
                  <label className="small ade-grow">Name
                    <input className="adm-input" maxLength={30} value={f.shop} onChange={(e) => set("shop", e.target.value)} placeholder="e.g. Jumia" required />
                  </label>
                  <label className="small">Price · {ad.currency || "USD"}
                    <input className="adm-input" type="number" min={0} step="any" value={f.price} onChange={(e) => set("price", e.target.value)} placeholder="Optional" />
                  </label>
                </div>
              </section>
            ) : <section>
              <h4>Advertiser</h4>
              <div className="ade-row">
                <label className="ade-logo">
                  <input type="file" accept="image/*" onChange={(e) => setLogoFile(e.target.files?.[0] || null)} />
                  <img src={logoUrl || f.logo || "/icon.png"} alt="" />
                  <span>Logo</span>
                </label>
                <label className="small ade-grow">Name
                  <input className="adm-input" maxLength={40} value={f.advertiser_name} onChange={(e) => set("advertiser_name", e.target.value)} placeholder="Anonixx" />
                </label>
              </div>
            </section>}

            <section>
              <h4>Message</h4>
              <label className="small">Caption <span className="muted">· first line is the headline</span>
                <textarea className="adm-input" rows={3} maxLength={900} value={f.title} onChange={(e) => set("title", e.target.value)} required />
              </label>
              <div className="ade-row">
                <label className="small ade-grow">Link
                  <input className="adm-input" type="url" value={f.link_url} onChange={(e) => set("link_url", e.target.value)} placeholder="https://…" required />
                </label>
                <a className={`adm-btn ade-test${validLink(f.link_url) ? "" : " off"}`} href={validLink(f.link_url) ? f.link_url.trim() : undefined}
                  target="_blank" rel="noopener noreferrer" aria-disabled={!validLink(f.link_url)}><ExternalLink size={14} /> Test link</a>
                <label className="small">Button
                  <input className="adm-input" maxLength={40} value={f.cta} onChange={(e) => set("cta", e.target.value)} placeholder="Check it out" />
                </label>
              </div>
            </section>

            <section>
              <h4>Audience</h4>
              <div className="ade-toggles">
                <button type="button" className={f.web ? "on" : ""} onClick={() => set("web", !f.web)}>Website</button>
                <button type="button" className={f.app ? "on" : ""} onClick={() => set("app", !f.app)}>App</button>
                <button type="button" className={f.adult ? "on" : ""} onClick={() => set("adult", !f.adult)}>18+ only</button>
              </div>
              <AdTargeting value={f.targeting} onChange={(t) => set("targeting", t)} interests={interests} />
            </section>

            <section>
              <h4>Schedule</h4>
              <div className="ade-row">
                <label className="small ade-grow">Starts <span className="muted">· blank = now</span>
                  <input className="adm-input" type="datetime-local" value={f.starts_at} onChange={(e) => set("starts_at", e.target.value)} />
                </label>
                <label className="small ade-grow">Ends <span className="muted">· blank = never</span>
                  <input className="adm-input" type="datetime-local" value={f.ends_at} onChange={(e) => set("ends_at", e.target.value)} />
                </label>
              </div>
            </section>
          </div>

          <aside className="ade-preview">
            <AdPreview ad={{
              ...f, advertiser_name: affiliate ? null : f.advertiser_name, advertiser_avatar: affiliate ? null : logoUrl || f.logo,
              media_url: fileUrl || f.media_url, media_type: fileType, price: Number(f.price) > 0 ? Number(f.price) : null, currency: ad.currency,
            }} />
          </aside>
        </div>

        <footer className="ade-foot">
          {err ? <p className="err small">{err}</p> : <span />}
          <div className="adm-actions">
            <button type="button" className="adm-btn" onClick={onClose}>Cancel</button>
            <button className="adm-btn primary" disabled={!!busy}>{busy || "Save changes"}</button>
          </div>
        </footer>
      </form>
    </div>
  );
}

function AdCard({ ad, interests, busy, onPreview, onEdit, onToggle, onDelete, onEarning, onClaims }: {
  ad: Ad; interests: Interest[]; busy: boolean; onPreview: () => void; onEdit: () => void; onToggle: () => void; onDelete: () => void;
  onEarning: () => void;
  onClaims: () => void;
}) {
  const affiliate = ad.ad_type === "affiliate";
  const state = stateOf(ad);
  const [results, setResults] = useState(false);
  const where = [...(ad.countries || []), ...(ad.places || []).map((k) => ad.place_labels?.[k] || k)];
  const label = (id: string) => interests.find((i) => i.id === id)?.label || id;
  const thumb = ad.media_type === "video" ? ad.cover_url : ad.media_url;
  return (
    <article className="adc">
      <button type="button" className="adc-thumb" onClick={onPreview} aria-label="Preview">
        {thumb ? <img src={thumb} alt="" /> : ad.media_type === "video" && ad.media_url ? <video src={ad.media_url} muted preload="metadata" /> : <Megaphone />}
        <span><Eye size={14} /> Preview</span>
      </button>
      <div className="adc-main">
        <div className="adc-top">
          <span className="adc-who"><img src={(!affiliate && ad.advertiser_avatar) || "/icon.png"} alt="" />{affiliate ? `Anonixx · ${ad.shop || ad.advertiser_name || "Shop"}` : ad.advertiser_name || "Anonixx"}</span>
          <Badge tone={TONE[state]}>{LABEL[state]}</Badge>
        </div>
        <p className="adc-cap">{ad.title}</p>
        {/^https?:\/\//.test(ad.link_url) ? (
          <a className="adc-link" href={ad.link_url} target="_blank" rel="noopener noreferrer">{ad.link_url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 60)}</a>
        ) : null}
        <div className="adc-chips">
          {(ad.platforms?.length ? ad.platforms : ["web", "app"]).map((p) => <span key={p}>{p === "web" ? "Website" : "App"}</span>)}
          <span>{where.length ? where.join(", ") : "Everywhere"}</span>
          {ad.interests?.length ? <span>{ad.interests.map(label).join(", ")}</span> : null}
          {ad.hours_start != null ? <span>{hoursLabel(ad.hours_start, ad.hours_end)}</span> : null}
          {ad.adult ? <span>18+ · next to matching drops only</span> : null}
          {affiliate ? <span>Affiliate{ad.commission_pct ? ` · ${ad.commission_pct}%` : ""}</span> : null}
          <span>{ad.expires_at ? `Ends ${fmtDate(ad.expires_at)}` : "No end date"}</span>
        </div>
        <div className="adc-stats">
          <span><b>{ad.views ?? 0}</b>views</span>
          <span><b>{ad.taps ?? 0}</b>taps</span>
          <span><b>{ad.tap_rate ?? 0}%</b>tap rate</span>
          {affiliate ? <span><b>{money(ad.earned ?? 0, ad.currency)}</b>earned</span> : null}
          {affiliate ? <span><b>{money(ad.per_1000 ?? 0, ad.currency)}</b>per 1k views</span> : null}
          <span><b>{ad.likes ?? 0}</b>likes</span>
          <span><b>{ad.hides ?? 0}</b>hid it</span>
        </div>
        <div className="adc-actions">
          <button className="adm-btn" disabled={busy} onClick={onEdit}><Pencil size={14} /> Edit</button>
          {affiliate ? <button className="adm-btn" disabled={busy} onClick={onEarning}><Coins size={14} /> Add sales</button> : null}
          {affiliate ? <button className="adm-btn" disabled={busy} onClick={onClaims}>Claims{ad.approved_claims?.length ? ` · ${ad.approved_claims.length}` : ""}</button> : null}
          {state !== "ended" ? (
            <button className="adm-btn" disabled={busy} onClick={onToggle}>{ad.active ? <><Pause size={14} /> Pause</> : <><Play size={14} /> Run</>}</button>
          ) : null}
          <button className="adm-btn" onClick={() => setResults((v) => !v)}>{results ? "Hide results" : "Results"}</button>
          <button className="adm-btn danger" disabled={busy} onClick={onDelete}><Trash2 size={14} /> Delete</button>
        </div>
        {results ? <AdResults path={`/ads/admin/${ad.id}/report`} /> : null}
      </div>
    </article>
  );
}

export default function AdminAds() {
  const [ads, setAds] = useState<Ad[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("all");
  const [editing, setEditing] = useState<Ad | null>(null);
  const [preview, setPreview] = useState<Ad | null>(null);
  const [interests, setInterests] = useState<Interest[]>([]);
  useEffect(() => { api<{ interests?: Interest[] }>("/ads/admin/interests").then((r) => setInterests(r.interests || [])).catch(() => {}); }, []);

  const load = useCallback(async () => {
    try {
      setAds((await api<{ ads: Ad[] }>("/ads/admin/all")).ads);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function run(id: string, fn: () => Promise<unknown>) {
    setBusy(id);
    try { await fn(); await load(); } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  }

  async function remove(ad: Ad) {
    if (!(await askConfirm({ title: "Delete this ad?", message: "It leaves the feed, with its comments and numbers.", confirmLabel: "Delete", tone: "danger", icon: "delete" }))) return;
    run(ad.id, () => api(`/ads/admin/${ad.id}`, { method: "DELETE" }));
  }

  async function addEarning(ad: Ad) {
    const v = await askPrompt({
      title: `Sales from ${ad.advertiser_name || "this offer"}`,
      message: `Commission the network reported, in ${ad.currency || "USD"}. A negative amount corrects one.`,
      confirmLabel: "Add",
      fields: [
        { name: "amount", label: "Amount", type: "number", placeholder: "0.00" },
        { name: "note", label: "Note", placeholder: "e.g. March payout" },
      ],
      validate: (f) => (Number.isFinite(Number(f.amount)) && Number(f.amount) !== 0 ? null : "Enter an amount."),
    });
    if (!v) return;
    run(ad.id, () => api(`/ads/admin/${ad.id}/earnings`, { body: { amount: Number(v.amount), note: v.note || null } }));
  }

  // What AI captions may say about the offer: only the merchant's approved claims.
  async function editClaims(ad: Ad) {
    const v = await askPrompt({
      title: `What we may say about ${ad.advertiser_name || "this offer"}`,
      message: "AI captions use only these claims, word for word in spirit. Leave empty and it names the offer only.",
      confirmLabel: "Save",
      fields: [
        { name: "claims", label: "Approved claims, separated by ;", placeholder: "Made with lavender oil; Free delivery in Nairobi", initial: (ad.approved_claims || []).join("; "), maxLength: 1200 },
        { name: "rules", label: "Merchant rules (for you)", placeholder: "e.g. No before/after claims", initial: ad.merchant_rules || "", maxLength: 1000 },
      ],
    });
    if (!v) return;
    const approved_claims = (v.claims || "").split(";").map((c) => c.trim()).filter(Boolean);
    run(ad.id, () => api(`/ads/admin/${ad.id}`, { method: "PATCH", body: { approved_claims, merchant_rules: v.rules || "" } }));
  }

  const counts = useMemo(() => {
    const c: Record<Tab, number> = { all: 0, running: 0, paused: 0, ended: 0 };
    for (const a of ads || []) { c.all++; c[stateOf(a)]++; }
    return c;
  }, [ads]);
  const shown = (ads || []).filter((a) => tab === "all" || stateOf(a) === tab);

  return (
    <>
      <div className="adm-pagehead">
        <div>
          <h2>Ads</h2>
          <p>About one in every 9 slides, 3 times a day per person at most. Premium members see none.</p>
        </div>
        <Link href="/admin/post?ad=1" className="adm-btn primary"><Plus size={15} /> New ad</Link>
      </div>

      <div className="adm-tabs">
        {TABS.map((t) => (
          <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
            {t} {counts[t] ? `· ${counts[t]}` : ""}
          </button>
        ))}
      </div>

      {error ? <p className="err">{error}</p> : null}
      {!ads ? <p className="muted">Loading…</p> : shown.length === 0 ? (
        <div className="adc-empty">
          <Megaphone />
          <p>{tab === "all" ? "No ads yet." : "Nothing here."}</p>
          {tab === "all" ? <Link href="/admin/post?ad=1" className="adm-btn primary"><Plus size={15} /> Make your first ad</Link> : null}
        </div>
      ) : (
        <div className="adc-list">
          {shown.map((ad) => (
            <AdCard
              key={ad.id} ad={ad} interests={interests} busy={busy === ad.id}
              onPreview={() => setPreview(ad)} onEdit={() => setEditing(ad)} onDelete={() => remove(ad)}
              onToggle={() => run(ad.id, () => api(`/ads/admin/${ad.id}`, { method: "PATCH", body: { active: !ad.active } }))}
              onEarning={() => addEarning(ad)}
              onClaims={() => editClaims(ad)}
            />
          ))}
        </div>
      )}

      {editing ? (
        <Editor ad={editing} interests={interests} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />
      ) : null}
      {preview ? (
        <div className="adm-modal" onClick={() => setPreview(null)}>
          <div className="ade-only" onClick={(e) => e.stopPropagation()}>
            <AdPreview ad={preview.ad_type === "affiliate" ? { ...preview, advertiser_name: null, advertiser_avatar: null } : preview} />
            <div className="adm-actions">
              <button className="adm-btn" onClick={() => { setEditing(preview); setPreview(null); }}><Pencil size={14} /> Edit</button>
              <button className="adm-btn" onClick={() => setPreview(null)}>Close</button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
