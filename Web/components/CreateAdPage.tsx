"use client";
// Promote a drop, your Room or a business, step by step: what, the ad (with up to two more versions to
// test), who sees it, goal and budget, review and pay. Paid per view from a budget held up front
// (backend ads.py /ads/campaigns). App twin: Frontend/src/screens/feed/CreateAdScreen.jsx.
import { useEffect, useState } from "react";
import Link from "next/link";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import useDraft from "@/lib/useDraft";
import { uploadFile, type UploadKind } from "@/lib/upload";
import AppShell from "./AppShell";
import AdPreview from "./admin/AdPreview";
import AdTargeting, { EMPTY_TARGETING, hoursLabel, targetingBody, type Estimate, type Interest, type Targeting } from "./ads/AdTargeting";
import "@/app/money.css";

type MyDrop = { id: string; confession: string | null; media_type?: string | null };
type Rules = {
  coins_per_1000: number; business_per_1000?: number; min_budget: number; ctas: string[]; business_ctas?: string[];
  interests?: Interest[]; surcharge_pct?: number; max_versions?: number;
  can_advertise: boolean; reason: string | null;
};
type Target = "drop" | "room" | "business";
type Version = { title: string; file: File | null };
const FIRST_CTA: Record<Target, string> = { drop: "Link Up", room: "Visit my Room", business: "Shop now" };

const STEPS = ["Promote", "Your ad", "Audience", "Budget", "Review"] as const;
const BUDGETS = [50, 100, 250, 500, 1000];
const GENDERS = [{ id: "female", label: "Women" }, { id: "male", label: "Men" }, { id: "nonbinary", label: "Non-binary" }];
const AUDIENCES = [
  { id: "spenders", label: "People who spend", hint: "Only people who buy coins or pay for link ups." },
  { id: "retarget", label: "Saw your ads, didn't tap", hint: "Only people who saw your other ads in the last 30 days." },
  { id: "lookalike", label: "People like your tappers", hint: "Favours people similar to those who tap your ads." },
] as const;
type AudienceId = (typeof AUDIENCES)[number]["id"];
const mediaKind = (f: File) => (f.type === "image/gif" ? "gif" : f.type.startsWith("video/") ? "video" : "image");

function Inner() {
  const { refresh, user } = useAuth();
  const [rules, setRules] = useState<Rules | null>(null);
  const [drops, setDrops] = useState<MyDrop[] | null>(null);
  const [step, setStep] = useState(0);
  const [target, setTarget] = useState<Target>("drop");
  const [dropId, setDropId] = useState("");
  const [title, setTitle, clearTitle] = useDraft("ad:title", "");
  const [cta, setCta] = useState("Link Up");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [versions, setVersions] = useState<Version[]>([]);
  const [brand, setBrand] = useState("");
  const [site, setSite] = useState("");
  const [logo, setLogo] = useState<File | null>(null);
  const [logoUrl, setLogoUrl] = useState("");
  const [targeting, setTargeting] = useState<Targeting>(EMPTY_TARGETING);
  const [estimate, setEstimate] = useState<Estimate>(null);
  const [audiences, setAudiences] = useState<AudienceId[]>([]);
  const [genders, setGenders] = useState<string[]>([]);
  const [ageMin, setAgeMin] = useState("");
  const [ageMax, setAgeMax] = useState("");
  const [goal, setGoal] = useState<"reach" | "taps">("reach");
  const [budget, setBudget] = useState(100);
  const [daily, setDaily] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [needCoins, setNeedCoins] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    api<Rules>("/ads/campaigns/rules").then(setRules).catch(() => {});
    api<{ drops: MyDrop[] }>("/ads/my-drops").then((r) => setDrops(r.drops)).catch(() => setDrops([]));
  }, []);
  useEffect(() => {
    if (!file) { setPreview(""); return; }
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  useEffect(() => {
    if (!logo) { setLogoUrl(""); return; }
    const u = URL.createObjectURL(logo);
    setLogoUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [logo]);

  const business = target === "business";
  const base = (business ? rules?.business_per_1000 : rules?.coins_per_1000) ?? (business ? 80 : 50);
  const layers = Number(targeting.places.length > 0) + Number(targeting.interests.length > 0 || audiences.length > 0);
  const extraPct = (rules?.surcharge_pct ?? 20) * layers;
  const rate = Math.ceil((base * (100 + extraPct)) / 100);
  const ctas = (business ? rules?.business_ctas : rules?.ctas) || (business ? ["Shop now", "Learn more", "Visit site"] : ["Link Up", "See more", "Visit my Room"]);
  const maxExtra = (rules?.max_versions ?? 3) - 1;
  const pick = (t: Target) => { setTarget(t); setCta(FIRST_CTA[t]); };
  const views = Math.floor((budget * 1000) / rate);
  const balance = user?.coin_balance ?? 0;
  const has = (id: AudienceId) => audiences.includes(id);
  const extra = {
    genders, age_min: ageMin ? Number(ageMin) : null, age_max: ageMax ? Number(ageMax) : null,
    spenders: has("spenders"), retarget: has("retarget"),
  };

  function check(): string {
    if (step === 0 && target === "drop" && !dropId) return "Pick the drop you want to promote.";
    if (step === 0 && business && !brand.trim()) return "Add your business name.";
    if (step === 0 && business && !/^https:\/\/[^\s/]+\.[^\s]+$/.test(site.trim())) return "Use a full https:// link to your site.";
    if (step === 1 && !title.trim()) return "Write what your ad says.";
    if (step === 1 && target !== "drop" && !file) return "Add a photo or video for your ad.";
    if (step === 1 && versions.some((v) => !v.title.trim() && !v.file)) return "Give each extra version a caption or a photo, or remove it.";
    if (step === 2 && ageMin && Number(ageMin) < 18) return "Ads only reach people 18 and over.";
    if (step === 2 && ageMin && ageMax && Number(ageMin) > Number(ageMax)) return "The youngest age has to be under the oldest.";
    if (step === 2 && estimate?.too_narrow) return "Too few people match. Add more places or interests.";
    if (step === 3 && budget < (rules?.min_budget ?? 50)) return `The smallest budget is ${rules?.min_budget ?? 50} coins.`;
    return "";
  }

  function next() {
    const why = check();
    setError(why);
    if (!why) setStep((s) => Math.min(s + 1, STEPS.length - 1));
  }

  async function upload(f: File) {
    const kind = mediaKind(f);
    return { media_url: await uploadFile(f, (kind === "video" ? "video" : "image") as UploadKind), media_type: kind };
  }

  async function submit() {
    setBusy(true); setError(""); setNeedCoins(false);
    try {
      const main = file ? await upload(file) : { media_url: null, media_type: "image" };
      const variants = [];
      for (const v of versions) variants.push({ title: v.title.trim(), ...(v.file ? await upload(v.file) : {}) });
      const advertiser_avatar = business && logo ? await uploadFile(logo, "image") : null;
      await api("/ads/campaigns", {
        body: {
          target_type: target, drop_id: target === "drop" ? dropId : null, title: title.trim(), cta, ...main,
          ...targetingBody(targeting), genders,
          age_min: ageMin ? Number(ageMin) : null, age_max: ageMax ? Number(ageMax) : null,
          spenders: has("spenders"), retarget: has("retarget"), lookalike: has("lookalike"), goal, variants,
          budget_coins: budget, daily_coins: daily ? Number(daily) : null,
          ...(business ? { advertiser_name: brand.trim(), advertiser_avatar, link_url: site.trim() } : {}),
        },
      });
      clearTitle();
      refresh();
      setDone(true);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 402 || e.code === "coins_short")) setNeedCoins(true);
      setError((e as Error).message);
    }
    setBusy(false);
  }

  if (done) {
    return (
      <div className="empty">
        <h2>Ad sent for review</h2>
        <p>{budget} coins are held. It goes live once we approve it. Rejected, every coin comes back. Stop it any time and the unused coins come back.</p>
        <div className="row"><Link href="/ads" className="pill">See my ads</Link></div>
      </div>
    );
  }
  if (rules && !rules.can_advertise) {
    return <div className="empty"><h2>Not yet</h2><p>{rules.reason}</p><div className="row"><Link href="/" className="pill">Back to feed</Link></div></div>;
  }

  const selected = drops?.find((d) => d.id === dropId);
  const label = (id: string) => rules?.interests?.find((i) => i.id === id)?.label || id;
  const where = [...targeting.countries, ...targeting.places.map((k) => targeting.placeLabels[k] || k)];
  return (
    <div className="pad form">
      <ol className="ad-steps" aria-label="Steps">
        {STEPS.map((s, i) => <li key={s} className={i === step ? "on" : i < step ? "done" : ""}>{s}</li>)}
      </ol>

      {step === 0 ? (
        <>
          <h3>What do you want to promote?</h3>
          <div className="chips">
            <button type="button" className={target === "drop" ? "on" : ""} onClick={() => pick("drop")}>A drop</button>
            <button type="button" className={target === "room" ? "on" : ""} onClick={() => pick("room")}>My Room</button>
            <button type="button" className={business ? "on" : ""} onClick={() => pick("business")}>A business</button>
          </div>
          {target === "drop" ? (
            <label className="field">Your drop
              <select value={dropId} onChange={(e) => setDropId(e.target.value)}>
                <option value="">{drops === null ? "Loading…" : drops.length ? "Choose a drop" : "You have no live drops"}</option>
                {(drops || []).map((d) => <option key={d.id} value={d.id}>{(d.confession || "Drop with media").slice(0, 60)}</option>)}
              </select>
            </label>
          ) : business ? (
            <>
              <p className="muted small">Sell a product, shop or service. Your ad shows your business, never your account.</p>
              <label className="field">Business name
                <input value={brand} maxLength={40} onChange={(e) => setBrand(e.target.value)} placeholder="e.g. Velvet Store" />
              </label>
              <label className="field">Website link
                <input value={site} inputMode="url" onChange={(e) => setSite(e.target.value)} placeholder="https://" />
              </label>
              <label className="field">Logo (optional)
                <input type="file" accept="image/*" onChange={(e) => setLogo(e.target.files?.[0] || null)} />
              </label>
            </>
          ) : <p className="muted small">People who tap your ad land in your Room.</p>}
        </>
      ) : null}

      {step === 1 ? (
        <>
          <h3>Your ad</h3>
          <label className="field">What it says (first line shows in bold)
            <textarea rows={4} maxLength={900} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What stops the scroll?" />
          </label>
          <label className="field">{target === "drop" ? "Photo or video (blank = use the drop's)" : "Photo or video"}
            <input type="file" accept="image/*,video/*" onChange={(e) => setFile(e.target.files?.[0] || null)} />
          </label>
          {preview && file?.type.startsWith("image/") ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="preview" src={preview} alt="" />
          ) : null}
          {preview && file?.type.startsWith("video/") ? <video className="preview" src={preview} controls muted /> : null}
          <div className="field">Button
            <div className="chips">
              {ctas.map((c) => <button type="button" key={c} className={c === cta ? "on" : ""} onClick={() => setCta(c)}>{c}</button>)}
            </div>
          </div>

          {versions.map((v, i) => (
            <div key={i} className="ad-version">
              <div className="ad-version-head">
                <span>Version {"BC"[i]}</span>
                <button type="button" onClick={() => setVersions((cur) => cur.filter((_, j) => j !== i))}>Remove</button>
              </div>
              <label className="field">What it says
                <textarea rows={3} maxLength={900} value={v.title} placeholder="Blank = same as your first version"
                  onChange={(e) => setVersions((cur) => cur.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
              </label>
              <label className="field">Photo or video (blank = same)
                <input type="file" accept="image/*,video/*"
                  onChange={(e) => { const f = e.target.files?.[0] || null; setVersions((cur) => cur.map((x, j) => (j === i ? { ...x, file: f } : x))); }} />
              </label>
            </div>
          ))}
          {versions.length < maxExtra ? (
            <button type="button" className="pill" onClick={() => setVersions((cur) => [...cur, { title: "", file: null }])}>
              Add version {"BC"[versions.length]} to test
            </button>
          ) : null}
          {versions.length ? <p className="muted small">Each version starts with an even chance. The one people tap more gets shown more.</p> : null}
        </>
      ) : null}

      {step === 2 ? (
        <>
          <h3>Who sees it</h3>
          <p className="muted small">Leave anything empty to reach everyone.</p>
          <AdTargeting value={targeting} onChange={setTargeting} interests={rules?.interests || []} extra={extra} onEstimate={setEstimate}>
            <div className="field">Gender
              <div className="chips">
                {GENDERS.map((g) => (
                  <button type="button" key={g.id} className={genders.includes(g.id) ? "on" : ""}
                    onClick={() => setGenders((cur) => (cur.includes(g.id) ? cur.filter((x) => x !== g.id) : [...cur, g.id]))}>{g.label}</button>
                ))}
              </div>
            </div>
            <div className="ad-row">
              <label className="field">Age from<input inputMode="numeric" value={ageMin} onChange={(e) => setAgeMin(e.target.value.replace(/\D/g, "").slice(0, 2))} placeholder="18" /></label>
              <label className="field">to<input inputMode="numeric" value={ageMax} onChange={(e) => setAgeMax(e.target.value.replace(/\D/g, "").slice(0, 2))} placeholder="Any" /></label>
            </div>
            <div className="field">Audiences
              {AUDIENCES.map((a) => (
                <button type="button" key={a.id} className={`ad-toggle${has(a.id) ? " on" : ""}`} aria-pressed={has(a.id)}
                  onClick={() => setAudiences((cur) => (cur.includes(a.id) ? cur.filter((x) => x !== a.id) : [...cur, a.id]))}>
                  <i aria-hidden /><span><b>{a.label}</b><small>{a.hint}</small></span>
                </button>
              ))}
            </div>
          </AdTargeting>
        </>
      ) : null}

      {step === 3 ? (
        <>
          <h3>Goal and budget</h3>
          <div className="field">Goal
            <div className="chips">
              <button type="button" className={goal === "reach" ? "on" : ""} onClick={() => setGoal("reach")}>Reach the most people</button>
              <button type="button" className={goal === "taps" ? "on" : ""} onClick={() => setGoal("taps")}>Get the most taps</button>
            </div>
          </div>
          <div className="chips">
            {BUDGETS.map((b) => <button type="button" key={b} className={b === budget ? "on" : ""} onClick={() => setBudget(b)}>{b} coins</button>)}
          </div>
          <p className="ad-est">About <b>{views.toLocaleString()}</b> views</p>
          <p className="muted small">
            {rate} coins per 1,000 views{extraPct ? ` (targeting adds ${extraPct}%)` : ""}. You pay only for views you get; whatever is left comes back when you stop the ad.
          </p>
          <label className="field">Daily limit (optional)
            <input inputMode="numeric" value={daily} onChange={(e) => setDaily(e.target.value.replace(/\D/g, ""))} placeholder="Coins per day" />
          </label>
        </>
      ) : null}

      {step === 4 ? (
        <>
          <h3>Review</h3>
          {business || preview ? (
            <AdPreview ad={{
              title, cta, media_url: preview || null,
              media_type: file?.type.startsWith("video/") ? "video" : "image",
              advertiser_name: business ? brand : user?.anonymous_name, advertiser_avatar: business ? logoUrl || null : user?.avatar_url,
            }} />
          ) : null}
          <dl className="ad-review">
            <dt>Promoting</dt><dd>{business ? `${brand.trim()} · ${site.trim()}` : target === "room" ? "Your Room" : (selected?.confession || "Your drop").slice(0, 80)}</dd>
            <dt>Says</dt><dd style={{ whiteSpace: "pre-line" }}>{title}</dd>
            {versions.length ? <><dt>Versions</dt><dd>{versions.length + 1}, the stronger one shows more</dd></> : null}
            <dt>Button</dt><dd>{cta}</dd>
            <dt>Where</dt><dd>{where.length ? where.join(", ") : "Everywhere"}</dd>
            <dt>Interests</dt><dd>{targeting.interests.length ? targeting.interests.map(label).join(", ") : "Any"}</dd>
            <dt>When</dt><dd>{hoursLabel(targeting.hoursStart, targeting.hoursEnd)}</dd>
            <dt>Audience</dt><dd>{[genders.length ? genders.map((g) => GENDERS.find((x) => x.id === g)?.label).join(", ") : "Everyone", ageMin || ageMax ? `${ageMin || 18}–${ageMax || "any"}` : "", ...AUDIENCES.filter((a) => has(a.id)).map((a) => a.label)].filter(Boolean).join(" · ")}</dd>
            <dt>Goal</dt><dd>{goal === "taps" ? "Most taps" : "Most people"}</dd>
            <dt>Budget</dt><dd>{budget} coins · about {views.toLocaleString()} views{daily ? ` · up to ${daily} a day` : ""}</dd>
            <dt>Your coins</dt><dd>{balance}</dd>
          </dl>
          <p className="muted small">We review every ad before it runs. Rejected, every coin comes back.</p>
        </>
      ) : null}

      {error ? <div className="err">{error}</div> : null}
      {needCoins ? <Link href="/coins" className="pill">Get coins</Link> : null}
      <div className="row">
        {step > 0 ? <button type="button" className="pill" onClick={() => { setError(""); setStep(step - 1); }} disabled={busy}>Back</button> : null}
        {step < STEPS.length - 1
          ? <button type="button" className="btn" onClick={next}>Next</button>
          : <button type="button" className="btn" onClick={submit} disabled={busy}>{busy ? "Sending…" : `Send for review · ${budget} coins`}</button>}
      </div>
    </div>
  );
}

export default function CreateAdPage() {
  return <AppShell title="New ad" back="/ads"><Inner /></AppShell>;
}
