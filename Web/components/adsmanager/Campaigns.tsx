"use client";
// Your campaigns: status, spend against budget, reach, taps, results by area; pay, pause, stop
// (unspent budget is refunded) and receipts. App twin: Frontend/src/screens/ads/AdsCampaigns.jsx.
import { useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { askConfirm } from "@/lib/confirm";
import AdResults from "../ads/AdResults";
import { STATUS_LABEL, usd, type Campaign, type Rules } from "@/lib/adsManager";
import PayPanel from "./PayPanel";

type Props = { campaigns: Campaign[]; rules: Rules; phone: string; onChange: () => void; onNew: () => void };

export default function Campaigns({ campaigns, rules, phone, onChange, onNew }: Props) {
  const [open, setOpen] = useState("");
  const [paying, setPaying] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function act(id: string, fn: () => Promise<unknown>) {
    setBusy(id); setError("");
    try { await fn(); onChange(); } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  }

  async function stop(c: Campaign) {
    const left = Math.max(0, c.budget_usd - c.spent_usd);
    if (!(await askConfirm({ title: "Stop this campaign?", message: `It leaves the feed for good. ${usd(left)} unspent is refunded.`, confirmLabel: "Stop", tone: "danger", icon: "warning" }))) return;
    act(c.id, () => api(`/ads-manager/campaigns/${c.id}/stop`, { method: "POST" }));
  }

  async function remove(c: Campaign) {
    if (!(await askConfirm({ title: "Delete this campaign?", message: "It hasn't been paid, so nothing is charged.", confirmLabel: "Delete", tone: "danger", icon: "delete" }))) return;
    act(c.id, () => api(`/ads-manager/campaigns/${c.id}`, { method: "DELETE" }));
  }

  if (!campaigns.length) {
    return (
      <div className="empty">
        <h2>No campaigns yet</h2>
        <p>Show your business to people who are up at night and paying attention.</p>
        <div className="row"><button type="button" className="btn" onClick={onNew}>Create a campaign</button></div>
      </div>
    );
  }

  return (
    <>
      {error ? <p className="err">{error}</p> : null}
      <ul className="am-list">
        {campaigns.map((c) => {
          const live = c.status === "approved" || c.status === "pending_review";
          const pct = c.budget_usd ? Math.min(100, Math.round((c.spent_usd / c.budget_usd) * 100)) : 0;
          const label = live && !c.active ? "Paused" : c.payment?.status === "pending" && c.status === "unpaid" ? "Payment pending" : STATUS_LABEL[c.status];
          return (
            <li key={c.id} className="am-card am-item">
              <div className="am-item-top">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {c.cover_url || (c.media_type === "image" && c.media_url) ? <img src={(c.cover_url || c.media_url)!} alt="" /> : <span className="am-thumb" />}
                <div>
                  <b>{c.title.split("\n")[0].slice(0, 70)}</b>
                  <span className={`am-status s-${c.status}${live && !c.active ? " paused" : ""}`}>{label}</span>
                </div>
              </div>
              {c.review_note && c.status === "rejected" ? <p className="am-note bad">{c.review_note}</p> : null}
              <div className="am-meter" aria-label={`${pct}% of budget spent`}><i style={{ width: `${pct}%` }} /></div>
              <p className="small muted">
                {usd(c.spent_usd)} of {usd(c.budget_usd)} · {c.reached.toLocaleString()} of ~{c.views_cap.toLocaleString()} people · {c.taps} taps · {c.tap_rate}% tap rate
              </p>
              {c.refund ? <p className="small muted">Refund {usd(c.refund.usd)}: {c.refund.status === "refunded" ? "sent" : "on its way"}</p> : null}
              {open === c.id ? <AdResults path={`/ads-manager/campaigns/${c.id}/report`} /> : null}
              {paying === c.id ? <PayPanel campaignId={c.id} budget={c.budget_usd} rules={rules} phone={phone} onPaid={() => { setPaying(""); onChange(); }} /> : null}
              <div className="row">
                {c.status === "unpaid" ? (
                  <>
                    <button type="button" className="pill" onClick={() => setPaying(paying === c.id ? "" : c.id)}>{paying === c.id ? "Close" : "Pay"}</button>
                    <button type="button" className="pill ghost" disabled={busy === c.id} onClick={() => remove(c)}>Delete</button>
                  </>
                ) : (
                  <button type="button" className="pill ghost" onClick={() => setOpen(open === c.id ? "" : c.id)}>{open === c.id ? "Hide results" : "Results"}</button>
                )}
                {live ? (
                  <>
                    <button type="button" className="pill ghost" disabled={busy === c.id} onClick={() => act(c.id, () => api(`/ads-manager/campaigns/${c.id}`, { method: "PATCH", body: { active: !c.active } }))}>{c.active ? "Pause" : "Resume"}</button>
                    <button type="button" className="pill ghost" disabled={busy === c.id} onClick={() => stop(c)}>Stop</button>
                  </>
                ) : null}
                {c.payment && c.payment.status !== "cancelled" && c.payment.status !== "failed" ? (
                  <Link className="pill ghost" href={`/ads-manager/receipt/${c.payment.id}`}>{c.payment.status === "paid" ? "Receipt" : "Invoice"}</Link>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
