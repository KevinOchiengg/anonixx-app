import { viewerCountry } from "./api";

export type Consent = "all" | "essential";

const KEY = "anx_consent";
export const CONSENT_EVENT = "anx-consent";

// EEA, UK and Switzerland: no visit statistics until the visitor accepts.
const OPT_IN = new Set([
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU",
  "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE", "IS", "LI", "NO", "GB", "CH",
]);

export function getConsent(): Consent | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === "all" || v === "essential" ? v : null;
  } catch {
    return null;
  }
}

export function setConsent(v: Consent) {
  try {
    localStorage.setItem(KEY, v);
    if (v === "essential") {
      localStorage.removeItem("anx_vid");
      localStorage.removeItem("anx_first");
      sessionStorage.removeItem("anx_sid");
      sessionStorage.removeItem("anx_sid_at");
    }
  } catch { /* storage blocked */ }
  window.dispatchEvent(new Event(CONSENT_EVENT));
}

/** Visit statistics are allowed: accepted, or not declined outside opt-in regions. */
export function statsConsented(): boolean {
  const c = getConsent();
  if (c) return c === "all";
  const cc = viewerCountry();
  return !cc || !OPT_IN.has(cc);
}

/** Ads follow the same rule: only after Accept in opt-in regions. */
export const adsConsented = statsConsented;
