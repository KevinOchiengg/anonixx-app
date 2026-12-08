"use client";
// Ads Manager: advertise on Anonixx and pay Anonixx directly. Verify once, then create, pay for and
// track campaigns. App twin: Frontend/src/screens/ads/AdsManagerScreen.jsx.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import AppShell from "../AppShell";
import { type Advertiser, type Campaign, type Rules } from "@/lib/adsManager";
import AccountForm from "./AccountForm";
import CampaignBuilder from "./CampaignBuilder";
import Campaigns from "./Campaigns";
import "@/app/adtargeting.css";
import "@/app/adsmanager.css";

type Tab = "campaigns" | "new" | "account";

function Inner() {
  const { user, ready } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const [rules, setRules] = useState<Rules | null>(null);
  const [advertiser, setAdvertiser] = useState<Advertiser | null | undefined>(undefined);
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null);
  const [tab, setTab] = useState<Tab>("campaigns");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api<{ campaigns: Campaign[] }>("/ads-manager/campaigns").then((r) => setCampaigns(r.campaigns)).catch((e) => setError((e as Error).message));
  }, []);

  useEffect(() => {
    if (!ready || !user) return;
    api<Rules>("/ads-manager/rules").then(setRules).catch((e) => setError((e as Error).message));
    api<{ advertiser: Advertiser | null }>("/ads-manager/me").then((r) => setAdvertiser(r.advertiser)).catch(() => setAdvertiser(null));
    load();
  }, [ready, user, load]);

  // Back from a card or PayPal checkout: confirm the payment, then tidy the address.
  useEffect(() => {
    const paid = params.get("paid");
    const cancel = params.get("cancel");
    if (!user || (!paid && !cancel)) return;
    if (paid) {
      setNote("Checking your payment…");
      api<{ status: string }>(`/ads-manager/payments/${paid}/confirm`, { method: "POST" })
        .then((r) => setNote(r.status === "paid" ? "Paid. Your campaign is in review, usually within a day." : "Payment not confirmed yet. It updates here once the provider confirms."))
        .catch(() => setNote(""))
        .finally(load);
    } else setNote("Payment cancelled. Your campaign is saved; pay any time.");
    router.replace("/ads-manager");
  }, [params, user, router, load]);

  if (!ready) return <p className="pad muted">Loading…</p>;
  if (!user) {
    return (
      <div className="empty">
        <h2>Advertise on Anonixx</h2>
        <p>Reach people at night, when they&apos;re paying attention. Pay per 1,000 people reached.</p>
        <div className="row"><Link href="/login?next=/ads-manager" className="btn">Sign in to start</Link></div>
      </div>
    );
  }
  if (!rules || advertiser === undefined) return <p className="pad muted">{error || "Loading…"}</p>;
  if (!user.age_verified) {
    return <div className="empty"><h2>Confirm you&apos;re 18+</h2><p>Advertisers must be adults. Confirm your age in Settings, then come back.</p><div className="row"><Link href="/settings" className="btn">Settings</Link></div></div>;
  }

  const verified = advertiser?.status === "approved";
  const view: Tab = !verified ? "account" : tab;

  return (
    <div className="pad am">
      {verified ? (
        <div className="am-tabs" role="tablist">
          {(["campaigns", "new", "account"] as Tab[]).map((t) => (
            <button key={t} role="tab" aria-selected={view === t} className={view === t ? "on" : ""} onClick={() => setTab(t)}>
              {t === "campaigns" ? "Campaigns" : t === "new" ? "New campaign" : "Account"}
            </button>
          ))}
        </div>
      ) : null}
      {note ? <p className="am-note">{note}</p> : null}
      {error ? <p className="err">{error}</p> : null}

      {view === "account" ? (
        advertiser && advertiser.status === "pending" && advertiser.has_document ? (
          <div className="am-card">
            <h3>Verification in progress</h3>
            <p className="muted">We&apos;re checking {advertiser.name}. You&apos;ll get a notification, usually within a day.</p>
          </div>
        ) : verified ? (
          <div className="am-card">
            <h3>{advertiser!.name}</h3>
            <p className="muted small">Verified · {rules.categories.find((c) => c.id === advertiser!.category)?.label} · {advertiser!.email}</p>
          </div>
        ) : (
          <AccountForm rules={rules} advertiser={advertiser} onSaved={setAdvertiser} />
        )
      ) : view === "new" ? (
        <CampaignBuilder rules={rules} advertiser={advertiser!} onDone={() => { setTab("campaigns"); load(); }} />
      ) : campaigns === null ? (
        <p className="muted">Loading…</p>
      ) : (
        <Campaigns campaigns={campaigns} rules={rules} phone={advertiser?.phone || ""} onChange={load} onNew={() => setTab("new")} />
      )}
    </div>
  );
}

export default function AdsManager() {
  return <AppShell title="Ads Manager" back="/settings"><Inner /></AppShell>;
}
