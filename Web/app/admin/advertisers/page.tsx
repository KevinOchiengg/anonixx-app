"use client";
/* eslint-disable @next/next/no-img-element -- ad media and logos from R2 */
// Ads Manager admin (super admin): verify advertisers, review paid campaigns, confirm bank transfers
// and send refunds. App twin: Frontend/src/screens/admin/AdminAdvertisersScreen.jsx.
import { useCallback, useEffect, useState } from "react";
import { api, API_URL, getToken } from "@/lib/api";
import { askConfirm, askPrompt } from "@/lib/confirm";
import { Badge, Tabs, fmtDate } from "@/components/admin/bits";
import AdPreview from "@/components/admin/AdPreview";
import "@/app/adsmanager.css";
import { METHOD_LABEL, STATUS_LABEL, usd, type Advertiser, type Campaign, type Method } from "@/lib/adsManager";

const TABS = ["verify", "review", "payments", "campaigns"] as const;
type Tab = (typeof TABS)[number];
type Overview = { advertisers_pending: number; campaigns_pending: number; bank_pending: number; refunds_due: number; running: number; revenue_usd: number };
type BankRow = { id: string; method: Method; usd: number; invoice: string | null; created_at: string | null; advertiser?: string; email?: string };
type RefundRow = { id: string; usd: number; method: Method; reason?: string; created_at: string | null; advertiser?: string; email?: string; phone?: string; automatic: boolean };

const reasonOf = (verb: string) => askPrompt({
  title: `${verb}: tell them why`, message: "They see this and can fix it.", confirmLabel: verb, tone: "danger",
  fields: [{ name: "note", label: "Reason", placeholder: "e.g. The ID photo is blurry." }],
  validate: (v) => (v.note ? null : "Write a reason."),
});

export default function AdminAdvertisers() {
  const [tab, setTab] = useState<Tab>("verify");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [advertisers, setAdvertisers] = useState<Advertiser[] | null>(null);
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null);
  const [money, setMoney] = useState<{ bank: BankRow[]; refunds: RefundRow[] } | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      setOverview(await api<Overview>("/ads-manager/admin/overview"));
      if (tab === "verify") setAdvertisers((await api<{ advertisers: Advertiser[] }>("/ads-manager/admin/advertisers?status=pending")).advertisers.filter((a) => a.has_document));
      if (tab === "review") setCampaigns((await api<{ campaigns: Campaign[] }>("/ads-manager/admin/campaigns?status=pending_review")).campaigns);
      if (tab === "campaigns") setCampaigns((await api<{ campaigns: Campaign[] }>("/ads-manager/admin/campaigns?status=all")).campaigns);
      if (tab === "payments") setMoney(await api<{ bank: BankRow[]; refunds: RefundRow[] }>("/ads-manager/admin/payments"));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [tab]);
  useEffect(() => { load(); }, [load]);

  async function run(id: string, fn: () => Promise<unknown>) {
    setBusy(id);
    try { await fn(); await load(); } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  }

  async function openDocument(a: Advertiser) {
    const w = window.open("", "_blank");
    try {
      const r = await fetch(`${API_URL}/ads-manager/admin/advertisers/${a.id}/document`, { headers: { Authorization: `Bearer ${getToken()}` } });
      if (!r.ok) throw new Error("No document");
      const url = URL.createObjectURL(await r.blob());
      if (w) w.location.href = url;
    } catch (e) {
      w?.close();
      setError((e as Error).message);
    }
  }

  async function decideAdvertiser(a: Advertiser, approve: boolean) {
    const v = approve ? { note: "" } : await reasonOf("Reject");
    if (!v) return;
    run(a.id, () => api(`/ads-manager/admin/advertisers/${a.id}/decision`, { body: { approve, note: v.note || null } }));
  }

  async function decideCampaign(c: Campaign, approve: boolean) {
    const v = approve ? { note: "" } : await reasonOf("Reject");
    if (!v) return;
    run(c.id, () => api(`/ads-manager/admin/campaigns/${c.id}/decision`, { body: { approve, note: v.note || null } }));
  }

  async function markPaid(p: BankRow) {
    const v = await askPrompt({
      title: `Mark ${p.invoice} paid?`, message: `Only once ${usd(p.usd)} is in the bank account.`, confirmLabel: "Mark paid",
      fields: [{ name: "reference", label: "Bank reference" }], validate: (x) => (x.reference ? null : "Enter the bank reference."),
    });
    if (v) run(p.id, () => api(`/ads-manager/admin/payments/${p.id}/mark-paid`, { body: { reference: v.reference } }));
  }

  async function sendRefund(r: RefundRow) {
    if (r.automatic) {
      if (!(await askConfirm({ title: `Refund ${usd(r.usd)}?`, message: `It goes back through ${METHOD_LABEL[r.method]} to ${r.advertiser}.`, confirmLabel: "Refund", icon: "coins" }))) return;
      run(r.id, () => api(`/ads-manager/admin/refunds/${r.id}/send`, { body: {} }));
      return;
    }
    const v = await askPrompt({
      title: `Refund ${usd(r.usd)} by ${METHOD_LABEL[r.method]}`, message: `Send it to ${r.advertiser} (${r.method === "mpesa" ? r.phone : r.email}) first, then enter the reference.`,
      confirmLabel: "Mark sent", fields: [{ name: "reference", label: "Reference" }], validate: (x) => (x.reference ? null : "Enter the reference."),
    });
    if (v) run(r.id, () => api(`/ads-manager/admin/refunds/${r.id}/send`, { body: { reference: v.reference } }));
  }

  const counts: Record<Tab, number> = {
    verify: overview?.advertisers_pending || 0, review: overview?.campaigns_pending || 0,
    payments: (overview?.bank_pending || 0) + (overview?.refunds_due || 0), campaigns: overview?.running || 0,
  };

  return (
    <>
      <div className="adm-pagehead">
        <div>
          <h2>Advertisers</h2>
          <p>{overview ? `${usd(overview.revenue_usd)} earned · ${overview.running} campaigns running` : "Ads Manager"}</p>
        </div>
      </div>
      <Tabs value={tab} options={TABS} onChange={setTab} />
      <p className="muted small">{tab === "verify" ? `${counts.verify} waiting` : tab === "review" ? `${counts.review} waiting` : tab === "payments" ? `${counts.payments} to handle` : ""}</p>
      {error ? <p className="err">{error}</p> : null}

      {tab === "verify" ? (
        !advertisers ? <p className="muted">Loading…</p> : !advertisers.length ? <p className="muted">Nobody waiting.</p> : (
          <div className="adm-list">
            {advertisers.map((a) => (
              <div key={a.id} className="adm-card">
                <b>{a.name} <Badge tone="warn">{a.kind}</Badge></b>
                <div className="muted small">{a.category} · {a.country} · {a.email} · {a.phone}</div>
                <div className="muted small">{a.website || "No website"}{a.reg_number ? ` · Reg ${a.reg_number}` : ""}</div>
                <div className="adm-foot">
                  <span className="muted small">{fmtDate(a.created_at)}</span>
                  <div className="adm-actions">
                    <button className="adm-btn" onClick={() => openDocument(a)}>View document</button>
                    <button className="adm-btn danger" disabled={busy === a.id} onClick={() => decideAdvertiser(a, false)}>Reject</button>
                    <button className="adm-btn primary" disabled={busy === a.id} onClick={() => decideAdvertiser(a, true)}>Verify</button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      ) : tab === "review" || tab === "campaigns" ? (
        !campaigns ? <p className="muted">Loading…</p> : !campaigns.length ? <p className="adm-empty">Nothing here yet.</p> : (
          <div className="adm-list">
            {campaigns.map((c) => (
              <div key={c.id} className="adm-card am-admin-row">
                <AdPreview ad={{ title: c.title, advertiser_name: c.advertiser_name, advertiser_avatar: c.advertiser_avatar, cta: c.cta, media_url: c.media_url, media_type: c.media_type }} />
                <div className="am-admin-main">
                  <b>{c.advertiser_name} <Badge tone={c.status === "approved" ? "ok" : c.status === "rejected" ? "bad" : "warn"}>{STATUS_LABEL[c.status]}</Badge></b>
                  <a className="muted small" href={c.link_url} target="_blank" rel="noopener noreferrer">{c.link_url}</a>
                  <div className="muted small">
                    {usd(c.budget_usd)} · {c.payment ? `${METHOD_LABEL[c.payment.method]} ${c.payment.status}` : "unpaid"} · {[...c.countries, ...c.places].join(", ") || "Everywhere"}
                  </div>
                  {tab === "campaigns" ? <div className="muted small">{usd(c.spent_usd)} spent · {c.reached.toLocaleString()} reached · {c.taps} taps</div> : null}
                  {tab === "review" ? (
                    <div className="adm-actions">
                      <button className="adm-btn danger" disabled={busy === c.id} onClick={() => decideCampaign(c, false)}>Reject and refund</button>
                      <button className="adm-btn primary" disabled={busy === c.id} onClick={() => decideCampaign(c, true)}>Approve</button>
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )
      ) : !money ? <p className="muted">Loading…</p> : (
        <>
          <h3>Bank transfers waiting</h3>
          {!money.bank.length ? <p className="muted">None.</p> : (
            <div className="adm-list">
              {money.bank.map((p) => (
                <div key={p.id} className="adm-card">
                  <b>{p.invoice} · {usd(p.usd)}</b>
                  <div className="muted small">{p.advertiser} · {p.email} · {fmtDate(p.created_at)}</div>
                  <div className="adm-actions"><button className="adm-btn primary" disabled={busy === p.id} onClick={() => markPaid(p)}>Mark paid</button></div>
                </div>
              ))}
            </div>
          )}
          <h3>Refunds to send</h3>
          {!money.refunds.length ? <p className="muted">None.</p> : (
            <div className="adm-list">
              {money.refunds.map((r) => (
                <div key={r.id} className="adm-card">
                  <b>{usd(r.usd)} · {METHOD_LABEL[r.method]}</b>
                  <div className="muted small">{r.advertiser} · {r.reason} · {fmtDate(r.created_at)}</div>
                  <div className="adm-actions">
                    <button className="adm-btn primary" disabled={busy === r.id} onClick={() => sendRefund(r)}>{r.automatic ? "Refund now" : "Mark sent"}</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}
