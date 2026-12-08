"use client";
import { useEffect, useState } from "react";
import Script from "next/script";
import { CONSENT_EVENT, adsConsented, inOptInRegion } from "@/lib/consent";

const CLIENT = process.env.NEXT_PUBLIC_ADSENSE_CLIENT;

type Gtag = (...args: unknown[]) => void;
declare global {
  interface Window { dataLayer?: unknown[]; gtag?: Gtag }
}

export function useAdsAllowed(): boolean {
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    const check = () => setAllowed(adsConsented());
    check();
    window.addEventListener(CONSENT_EVENT, check);
    return () => window.removeEventListener(CONSENT_EVENT, check);
  }, []);
  return allowed;
}

// Google Consent Mode: in the EEA, UK and Switzerland ads start with no consent and Google's own
// consent message grants it; elsewhere the visitor already accepted.
function consentDefaults() {
  window.dataLayer = window.dataLayer || [];
  window.gtag = window.gtag || function gtag() { window.dataLayer!.push(arguments); }; // eslint-disable-line prefer-rest-params
  const v = inOptInRegion() ? "denied" : "granted";
  window.gtag("consent", "default", { ad_storage: v, ad_user_data: v, ad_personalization: v, analytics_storage: v, wait_for_update: 500 });
}

export default function AdsScript() {
  const allowed = useAdsAllowed();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!CLIENT || !allowed || ready) return;
    consentDefaults();
    setReady(true);
  }, [allowed, ready]);
  if (!CLIENT || !allowed || !ready) return null;
  return (
    <Script
      async
      strategy="afterInteractive"
      crossOrigin="anonymous"
      src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${CLIENT}`}
    />
  );
}
