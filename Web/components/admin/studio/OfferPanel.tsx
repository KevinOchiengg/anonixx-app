"use client";
import { toLocalInput } from "../ScheduledDrops";
import { OFFER_CTAS, type Offer } from "./model";

export type OfferMeta = { interests: { id: string; label: string; adult: boolean }[]; currencies: string[] };

type Props = { offer: Offer; meta: OfferMeta | null; onChange: (o: Offer) => void };

// The shop behind an affiliate post. It runs as a "Sponsored" ad after drops about what it's for.
export default function OfferPanel({ offer, meta, onChange }: Props) {
  const put = <K extends keyof Offer>(k: K, v: Offer[K]) => onChange({ ...offer, [k]: v });
  const adultIds = new Set((meta?.interests || []).filter((i) => i.adult).map((i) => i.id));
  const toggle = (id: string) => {
    const interests = offer.interests.includes(id) ? offer.interests.filter((x) => x !== id) : [...offer.interests, id];
    onChange({ ...offer, interests, adult: offer.adult || adultIds.has(id) });
  };
  const forcedAdult = offer.interests.some((i) => adultIds.has(i));

  return (
    <div className="st-offer">
      <div className="st-offer-row">
        <label className="st-field">
          <b>Shop</b>
          <input type="text" maxLength={40} value={offer.shop} onChange={(e) => put("shop", e.target.value)} placeholder="e.g. Jumia" aria-label="Shop name" />
        </label>
        <label className="st-field">
          <b>Button</b>
          <select value={offer.cta} onChange={(e) => put("cta", e.target.value)} aria-label="Button">
            {OFFER_CTAS.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
      </div>

      <label className="st-field">
        <b>Affiliate link</b>
        <input type="url" inputMode="url" value={offer.link} onChange={(e) => put("link", e.target.value)} placeholder="https://…" aria-label="Affiliate link" />
      </label>

      <div className="st-field">
        <b>Shows after drops about</b>
        <div className="st-chips" role="group" aria-label="Interests">
          {(meta?.interests || []).map((i) => (
            <button key={i.id} type="button" className={offer.interests.includes(i.id) ? "on" : ""} aria-pressed={offer.interests.includes(i.id)} onClick={() => toggle(i.id)}>
              {i.label}{i.adult ? " · 18+" : ""}
            </button>
          ))}
        </div>
        <small className="st-hint">None picked: it can follow any calm drop.</small>
      </div>

      <label className="st-toggle">
        <span><b>18+ offer</b><small>Verified adults only, and only after a drop about it.</small></span>
        <input type="checkbox" role="switch" checked={offer.adult || forcedAdult} disabled={forcedAdult} onChange={(e) => put("adult", e.target.checked)} />
      </label>

      <div className="st-offer-row">
        <label className="st-field">
          <b>Commission %</b>
          <input type="number" min={0} max={100} step={0.5} value={offer.commission} onChange={(e) => put("commission", e.target.value)} placeholder="Optional" aria-label="Commission percent" />
        </label>
        <label className="st-field">
          <b>Paid in</b>
          <select value={offer.currency} onChange={(e) => put("currency", e.target.value)} aria-label="Currency">
            {(meta?.currencies || ["USD"]).map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
      </div>

      <label className="st-field">
        <b>Runs until</b>
        <input type="datetime-local" value={offer.until} min={toLocalInput(new Date(Date.now() + 3600000))} onChange={(e) => put("until", e.target.value)} aria-label="Runs until" />
        <small className="st-hint">Blank: until you pause it under Ads.</small>
      </label>
    </div>
  );
}
