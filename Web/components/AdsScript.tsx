"use client";
import { useEffect, useState } from "react";
import Script from "next/script";
import { CONSENT_EVENT, adsConsented } from "@/lib/consent";

const CLIENT = process.env.NEXT_PUBLIC_ADSENSE_CLIENT;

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

export default function AdsScript() {
  const allowed = useAdsAllowed();
  if (!CLIENT || !allowed) return null;
  return (
    <Script
      async
      strategy="afterInteractive"
      crossOrigin="anonymous"
      src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${CLIENT}`}
    />
  );
}
