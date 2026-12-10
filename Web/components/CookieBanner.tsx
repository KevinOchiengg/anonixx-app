"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { getConsent, setConsent, type Consent } from "@/lib/consent";

export default function CookieBanner() {
  const path = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (getConsent() !== null) return;
    const show = () => setOpen(true);
    const t = window.setTimeout(show, 20000);
    document.addEventListener("scroll", show, { capture: true, once: true, passive: true });
    return () => { window.clearTimeout(t); document.removeEventListener("scroll", show, { capture: true }); };
  }, []);

  if (!open || path?.startsWith("/admin")) return null;

  const choose = (v: Consent) => { setConsent(v); setOpen(false); };

  return (
    <div className="cookie-bar" role="dialog" aria-label="Cookies">
      <p>
        Cookies help us make your experience seamless. What happens here stays here.{" "}
        <Link href="/privacy">Privacy</Link>
      </p>
      <div className="cookie-actions">
        <button type="button" className="cookie-ghost" onClick={() => choose("essential")}>Essentials only</button>
        <button type="button" className="cookie-ok" onClick={() => choose("all")}>Accept</button>
      </div>
    </div>
  );
}
