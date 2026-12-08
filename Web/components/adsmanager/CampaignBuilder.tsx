"use client";
// A new campaign in four steps, like TikTok Ads Manager: the ad, who sees it, the budget, then review
// and pay. App twin: Frontend/src/screens/ads/AdsCampaignBuilder.jsx.
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { uploadFile } from "@/lib/upload";
import AdPreview from "../admin/AdPreview";
import AdTargeting, { EMPTY_TARGETING, hoursLabel, targetingBody, type Targeting } from "../ads/AdTargeting";
import { reachFor, usd, type Advertiser, type Rules } from "@/lib/adsManager";
import PayPanel from "./PayPanel";

const STEPS = ["Ad", "Audience", "Budget", "Pay"] as const;
const BUDGETS = [10, 25, 50, 100, 250];

type Props = { rules: Rules; advertiser: Advertiser; onDone: () => void };

export default function CampaignBuilder({ rules, advertiser, onDone }: Props) {
  const [step, setStep] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [title, setTitle] = useState("");
  const [link, setLink] = useState(advertiser.website || "");
  const [cta, setCta] = useState(rules.ctas[0]);
  const [targeting, setTargeting] = useState<Targeting>(EMPTY_TARGETING);
  const [budget, setBudget] = useState(Math.max(25, rules.min_budget_usd));
  const [campaignId, setCampaignId] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const kind = file?.type.startsWith("video/") ? "video" : "image";

  useEffect(() => {
    if (!file) { setPreview(""); return; }
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  const problem = [
    !file ? "Add a photo or video." : !title.trim() ? "Write what your ad says." : !/^https:\/\/\S+\.\S+/.test(link.trim()) ? "Add the https:// link people go to." : "",
    "",
    budget < rules.min_budget_usd ? `The smallest budget is ${usd(rules.min_budget_usd)}.` : "",
    "",
  ][step];

  async function create() {
    setError("");
    try {
      setBusy("Uploading…");
      const media_url = await uploadFile(file!, kind, (p) => setBusy(`Uploading… ${p}%`));
      setBusy("Saving…");
      const r = await api<{ id: string }>("/ads-manager/campaigns", {
        body: { title: title.trim(), media_url, media_type: kind, link_url: link.trim(), cta, budget_usd: budget, ...targetingBody(targeting) },
      });
      setCampaignId(r.id);
      setStep(3);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  const next = () => {
    if (problem) return setError(problem);
    setError("");
    if (step === 2) create(); else setStep(step + 1);
  };

  return (
    <div className="am-build">
      <ol className="am-steps">
        {STEPS.map((s, i) => <li key={s} className={i === step ? "on" : i < step ? "done" : ""}>{s}</li>)}
      </ol>

      <div className="am-build-body">
        <div className="am-card">
          {step === 0 ? (
            <>
              <label className="am-drop">
                <input type="file" accept="image/*,video/*" onChange={(e) => setFile(e.target.files?.[0] || null)} />
                <b>{file ? file.name : "Choose a photo or video"}</b>
                <small>Portrait (9:16) fills the screen. Videos up to 60 seconds work best.</small>
              </label>
              <label className="field">What it says
                <textarea rows={3} maxLength={500} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="The first line is the headline." />
              </label>
              <label className="field">Link<input type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…" /></label>
              <div className="field">Button
                <div className="am-chips">{rules.ctas.map((c) => <button key={c} type="button" className={cta === c ? "on" : ""} onClick={() => setCta(c)}>{c}</button>)}</div>
              </div>
              <p className="muted small">No phone numbers, handles or chat links. Ads that sell a person or a meetup are never approved.</p>
            </>
          ) : step === 1 ? (
            <AdTargeting value={targeting} onChange={setTargeting} interests={rules.interests} base="/ads-manager" />
          ) : step === 2 ? (
            <>
              <div className="field">Budget
                <div className="am-chips">{BUDGETS.filter((b) => b >= rules.min_budget_usd).map((b) => <button key={b} type="button" className={budget === b ? "on" : ""} onClick={() => setBudget(b)}>{usd(b)}</button>)}</div>
              </div>
              <label className="field">Or enter an amount (USD)
                <input type="number" min={rules.min_budget_usd} step={1} value={budget} onChange={(e) => setBudget(Number(e.target.value) || 0)} />
              </label>
              <div className="am-reach">
                <b>About {reachFor(budget, rules.price_per_1000_usd).toLocaleString()} people</b>
                <span className="muted small">{usd(rules.price_per_1000_usd)} per 1,000 people reached. Each person counts once a day. Unspent budget is refunded if you stop.</span>
              </div>
            </>
          ) : (
            <PayPanel campaignId={campaignId} budget={budget} rules={rules} phone={advertiser.phone || ""} onPaid={onDone} />
          )}

          {error ? <p className="err">{error}</p> : null}
          {step < 3 ? (
            <div className="row am-nav">
              {step > 0 ? <button type="button" className="btn ghost" disabled={!!busy} onClick={() => { setError(""); setStep(step - 1); }}>Back</button> : null}
              <button type="button" className="btn" disabled={!!busy} onClick={next}>{busy || (step === 2 ? "Continue to pay" : "Next")}</button>
            </div>
          ) : null}
        </div>

        <aside className="am-preview">
          <AdPreview ad={{ title, advertiser_name: advertiser.name, advertiser_avatar: advertiser.logo_url, cta, media_url: preview || null, media_type: kind }} />
          <p className="muted small">
            {[...targeting.countries, ...targeting.places.map((k) => targeting.placeLabels[k] || k)].join(", ") || "Everywhere"}
            {" · "}{hoursLabel(targeting.hoursStart, targeting.hoursEnd)}{" · "}{usd(budget)}
          </p>
        </aside>
      </div>
    </div>
  );
}
