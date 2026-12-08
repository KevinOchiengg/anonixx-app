"use client";
// Where (countries, counties/states, cities), interests and time of day for an ad, with a live
// estimate of how many people match. Used by the Ads Manager and the admin ad editor. App twin:
// Frontend/src/components/ads/AdTargeting.jsx. Backend: /places and /estimate under `base`.
import { useEffect, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { api } from "@/lib/api";
import "@/app/adtargeting.css";

export type Interest = { id: string; label: string; adult: boolean };
export type Targeting = {
  countries: string[];
  places: string[];
  placeLabels: Record<string, string>;
  interests: string[];
  hoursStart: number | null;
  hoursEnd: number | null;
};
export type EstimateExtra = { genders?: string[]; age_min?: number | null; age_max?: number | null; spenders?: boolean; retarget?: boolean };
type Place = { kind: "country" | "region" | "city"; key: string; label: string; sub: string | null; people: number };
export type Estimate = { people: number | null; too_narrow: boolean } | null;

export const EMPTY_TARGETING: Targeting = { countries: [], places: [], placeLabels: {}, interests: [], hoursStart: null, hoursEnd: null };

export const HOUR_PRESETS: { label: string; start: number | null; end: number | null }[] = [
  { label: "Any time", start: null, end: null },
  { label: "Daytime", start: 9, end: 18 },
  { label: "Evenings", start: 18, end: 0 },
  { label: "Late night", start: 21, end: 3 },
];

export const fmtHour = (h: number) => `${h % 12 || 12}${h < 12 ? "am" : "pm"}`;

export function hoursLabel(start: number | null | undefined, end: number | null | undefined): string {
  if (start == null || end == null || start === end) return "Any time";
  return `${fmtHour(start)}–${fmtHour(end)}`;
}

export function targetingFrom(ad?: {
  countries?: string[]; places?: string[]; place_labels?: Record<string, string>; interests?: string[];
  hours_start?: number | null; hours_end?: number | null;
} | null): Targeting {
  return {
    countries: ad?.countries || [], places: ad?.places || [], placeLabels: ad?.place_labels || {},
    interests: ad?.interests || [], hoursStart: ad?.hours_start ?? null, hoursEnd: ad?.hours_end ?? null,
  };
}

export const targetingBody = (t: Targeting) => ({
  countries: t.countries, places: t.places, interests: t.interests, hours_start: t.hoursStart, hours_end: t.hoursEnd,
});

export default function AdTargeting({ value, onChange, interests, extra, onEstimate, children, base = "/ads" }: {
  value: Targeting;
  onChange: (t: Targeting) => void;
  interests: Interest[];
  extra?: EstimateExtra;
  onEstimate?: (e: Estimate) => void;
  children?: ReactNode;
  base?: string;
}) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Place[]>([]);
  const [open, setOpen] = useState(false);
  const [est, setEst] = useState<Estimate>(null);
  const preset = HOUR_PRESETS.findIndex((p) => p.start === value.hoursStart && p.end === value.hoursEnd);
  const [custom, setCustom] = useState(preset < 0);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      api<{ places: Place[] }>(`${base}/places?q=${encodeURIComponent(q.trim())}`).then((r) => setHits(r.places)).catch(() => setHits([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q, open]);

  const extraKey = JSON.stringify(extra || {});
  useEffect(() => {
    const t = setTimeout(() => {
      api<{ people: number | null; too_narrow: boolean }>(`${base}/estimate`, {
        body: { countries: value.countries, places: value.places, interests: value.interests, ...(extra || {}) },
      }).then((r) => { setEst(r); onEstimate?.(r); }).catch(() => { setEst(null); onEstimate?.(null); });
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- extra is compared by value
  }, [value.countries, value.places, value.interests, extraKey]);

  const add = (p: Place) => {
    if (p.kind === "country") {
      if (!value.countries.includes(p.key)) onChange({ ...value, countries: [...value.countries, p.key] });
    } else if (!value.places.includes(p.key)) {
      onChange({ ...value, places: [...value.places, p.key], placeLabels: { ...value.placeLabels, [p.key]: p.sub ? `${p.label}, ${p.sub}` : p.label } });
    }
    setQ("");
    setOpen(false);
  };
  const chosen = new Set([...value.countries, ...value.places]);
  const toggleInterest = (id: string) =>
    onChange({ ...value, interests: value.interests.includes(id) ? value.interests.filter((x) => x !== id) : [...value.interests, id] });
  const setHours = (start: number | null, end: number | null) => onChange({ ...value, hoursStart: start, hoursEnd: end });

  return (
    <div className="tg">
      <div className="tg-block">
        <span className="tg-label">Where</span>
        {value.countries.length + value.places.length ? (
          <div className="tg-chosen">
            {value.countries.map((c) => (
              <span key={c} className="tg-tag">{c}
                <button type="button" aria-label={`Remove ${c}`} onClick={() => onChange({ ...value, countries: value.countries.filter((x) => x !== c) })}><X aria-hidden /></button>
              </span>
            ))}
            {value.places.map((k) => (
              <span key={k} className="tg-tag">{value.placeLabels[k] || k}
                <button type="button" aria-label="Remove place" onClick={() => onChange({ ...value, places: value.places.filter((x) => x !== k) })}><X aria-hidden /></button>
              </span>
            ))}
          </div>
        ) : null}
        <div className="tg-search">
          <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)} placeholder="Everywhere, or search a country, county, state or city" aria-label="Search places" />
          {open && hits.length ? (
            <ul className="tg-hits" role="listbox">
              {hits.filter((h) => !chosen.has(h.key)).map((h) => (
                <li key={`${h.kind}-${h.key}`}>
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => add(h)}>
                    <span><b>{h.label}</b>{h.sub ? <small>{h.sub}</small> : null}</span>
                    <em>{h.people ? `${h.people.toLocaleString()} people` : h.kind}</em>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>

      <div className="tg-block">
        <span className="tg-label">Interests</span>
        <div className="tg-chips">
          {interests.map((i) => (
            <button type="button" key={i.id} className={value.interests.includes(i.id) ? "on" : ""} onClick={() => toggleInterest(i.id)}>
              {i.label}{i.adult ? <sup>18+</sup> : null}
            </button>
          ))}
        </div>
        <small className="tg-hint">Reaches people who engage with these. Any 18+ interest makes the ad 18+ only.</small>
      </div>

      <div className="tg-block">
        <span className="tg-label">Time of day</span>
        <div className="tg-chips">
          {HOUR_PRESETS.map((p, i) => (
            <button type="button" key={p.label} className={!custom && preset === i ? "on" : ""} onClick={() => { setCustom(false); setHours(p.start, p.end); }}>
              {p.label}{p.start != null ? <small> {hoursLabel(p.start, p.end)}</small> : null}
            </button>
          ))}
          <button type="button" className={custom ? "on" : ""} onClick={() => { setCustom(true); if (value.hoursStart == null) setHours(20, 2); }}>Custom</button>
        </div>
        {custom ? (
          <div className="tg-hours">
            <select value={value.hoursStart ?? 20} onChange={(e) => setHours(Number(e.target.value), value.hoursEnd ?? 2)} aria-label="From">
              {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{fmtHour(h)}</option>)}
            </select>
            <span>to</span>
            <select value={value.hoursEnd ?? 2} onChange={(e) => setHours(value.hoursStart ?? 20, Number(e.target.value))} aria-label="To">
              {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{fmtHour(h)}</option>)}
            </select>
          </div>
        ) : null}
        <small className="tg-hint">In each viewer&apos;s own time.</small>
      </div>

      {children}

      <p className={`tg-est${est?.too_narrow ? " narrow" : ""}`} aria-live="polite">
        {!est ? "Counting people…" : est.too_narrow ? "Too narrow. Add more places or interests." : <>≈ <b>{(est.people || 0).toLocaleString()}</b> people match</>}
      </p>
    </div>
  );
}
