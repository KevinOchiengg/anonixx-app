"use client";
// Paying for a campaign: card and PayPal open the provider's page and come back to /ads-manager;
// M-Pesa sends a prompt to the phone; bank transfer shows an invoice. App twin: AdsPay.jsx.
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { METHOD_LABEL, usd, type Method, type Rules } from "@/lib/adsManager";

type Props = { campaignId: string; budget: number; rules: Rules; phone: string; onPaid: () => void };
type Started = { payment_id: string; method: Method; checkout_url?: string | null; amount?: number; currency?: string; invoice?: string | null; bank_details?: string };

export default function PayPanel({ campaignId, budget, rules, phone, onPaid }: Props) {
  const [method, setMethod] = useState<Method | "">(rules.methods[0] || "");
  const [mpesa, setMpesa] = useState(phone);
  const [started, setStarted] = useState<Started | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const timer = useRef<number>(0);

  useEffect(() => () => window.clearInterval(timer.current), []);

  async function start() {
    if (!method) return;
    setError(""); setBusy(true);
    try {
      const r = await api<Started>(`/ads-manager/campaigns/${campaignId}/pay`, { body: { method, ...(method === "mpesa" ? { phone: mpesa } : {}) } });
      setStarted(r);
      if (r.checkout_url) window.location.assign(r.checkout_url);
      if (r.method === "mpesa") {
        timer.current = window.setInterval(async () => {
          const p = await api<{ status: string }>(`/ads-manager/payments/${r.payment_id}`).catch(() => null);
          if (p?.status === "paid") { window.clearInterval(timer.current); onPaid(); }
          if (p?.status === "failed") { window.clearInterval(timer.current); setError("The M-Pesa payment didn't go through. Try again."); setStarted(null); }
        }, 4000);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!rules.methods.length) return <p className="muted">Payments open soon. Your campaign is saved; pay from Campaigns once they do.</p>;

  if (started?.method === "bank") {
    return (
      <div className="am-invoice">
        <h3>Invoice {started.invoice}</h3>
        <p>Send <b>{usd(budget)}</b> with <b>{started.invoice}</b> as the reference.</p>
        <pre>{started.bank_details}</pre>
        <p className="muted small">Your campaign goes to review once the money arrives. You&apos;ll get a notification.</p>
        <button type="button" className="btn ghost" onClick={onPaid}>Done</button>
      </div>
    );
  }
  if (started?.method === "mpesa") {
    return <p className="am-note">Check your phone and enter your M-Pesa PIN to pay KES {started.amount?.toLocaleString()}. This page updates by itself.</p>;
  }

  return (
    <div className="am-pay">
      <h3>Pay {usd(budget)}</h3>
      <div className="am-methods" role="radiogroup" aria-label="Payment method">
        {rules.methods.map((m) => (
          <button key={m} type="button" role="radio" aria-checked={method === m} className={method === m ? "on" : ""} onClick={() => setMethod(m)}>
            {METHOD_LABEL[m]}
            {m === "mpesa" ? <small>KES {Math.ceil(budget * rules.usd_to_kes).toLocaleString()}</small> : null}
          </button>
        ))}
      </div>
      {method === "mpesa" ? <label className="field">M-Pesa number<input type="tel" value={mpesa} onChange={(e) => setMpesa(e.target.value)} placeholder="07…" /></label> : null}
      {error ? <p className="err">{error}</p> : null}
      <button type="button" className="btn" disabled={busy || !method} onClick={start}>{busy ? "Starting…" : `Pay ${usd(budget)}`}</button>
      <p className="muted small">Your campaign goes to review once paid. If it isn&apos;t approved, you get your money back.</p>
    </div>
  );
}
