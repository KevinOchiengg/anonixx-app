"use client";
// A printable receipt (paid) or invoice (bank transfer waiting) for an Ads Manager payment.
import { use, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { METHOD_LABEL, usd, type Payment } from "@/lib/adsManager";
import "@/app/adsmanager.css";
import { Wordmark } from "@/components/Wordmark";

type Receipt = Payment & {
  receipt_ref: string | null; campaign: string; views: number | null; billed_to: string | null; email: string | null; bank_details: string | null;
};

export default function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [r, setR] = useState<Receipt | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api<Receipt>(`/ads-manager/payments/${id}`).then(setR).catch((e) => setError((e as Error).message)); }, [id]);

  if (error) return <main className="am-receipt"><p className="err">{error}</p></main>;
  if (!r) return <main className="am-receipt"><p className="muted">Loading…</p></main>;
  const paid = r.status === "paid";
  const when = new Date(r.paid_at || r.created_at || Date.now()).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
  return (
    <main className="am-receipt">
      <header>
        <span className="wordmark"><Wordmark height={20} ink="currentColor" /></span>
        <span>{paid ? "Receipt" : "Invoice"}</span>
      </header>
      <dl>
        <dt>Number</dt><dd>{r.invoice || r.id.slice(-10).toUpperCase()}</dd>
        <dt>Date</dt><dd>{when}</dd>
        <dt>Billed to</dt><dd>{r.billed_to}{r.email ? <><br />{r.email}</> : null}</dd>
        <dt>For</dt><dd>Ad campaign: {r.campaign}<br />About {(r.views || 0).toLocaleString()} people reached</dd>
        <dt>Paid with</dt><dd>{METHOD_LABEL[r.method]}{r.receipt_ref ? ` · ${r.receipt_ref}` : ""}</dd>
        <dt>Amount</dt><dd><b>{usd(r.usd)}</b>{r.currency && r.currency !== "USD" && r.amount ? ` (${r.currency} ${r.amount.toLocaleString()})` : ""}</dd>
        <dt>Status</dt><dd>{paid ? "Paid" : r.status === "pending" ? "Awaiting payment" : r.status}</dd>
      </dl>
      {!paid && r.bank_details ? <pre>{r.bank_details}</pre> : null}
      <div className="row am-noprint">
        <button type="button" className="btn" onClick={() => window.print()}>Print or save as PDF</button>
        <Link href="/ads-manager" className="btn ghost">Back</Link>
      </div>
    </main>
  );
}
