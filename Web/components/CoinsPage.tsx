"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Crown } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import AppShell from "./AppShell";
import "@/app/money.css";

/** Coins and Premium, priced for the visitor's country (GET /geo/config). Payment options appear
 * after a pack or plan is picked; M-Pesa only where it exists. */
type Pack = { id: string; coins: number; label: string; tag: string | null; display_price: string; kes?: number };
type Plan = { id: string; label: string; days: number; kes: number; usd_display?: string; save?: string | null };

type Buying = { kind: "coins" | "premium"; id: string; title: string; price: string };

function Inner() {
  const { user, refresh } = useAuth();
  const [packs, setPacks] = useState<Pack[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [mpesa, setMpesa] = useState(false);
  const [buying, setBuying] = useState<Buying | null>(null);
  const [method, setMethod] = useState<Method["id"] | null>(null);
  const [phone, setPhone] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "waiting" | "done" | "failed">("idle");
  const [msg, setMsg] = useState("");
  const timer = useRef<number | null>(null);

  useEffect(() => {
    api<{ show_mpesa: boolean; packages: Pack[] }>("/geo/config")
      .then((r) => { setMpesa(Boolean(r.show_mpesa)); setPacks(r.packages); })
      .catch(() => {});
    api<{ plans: Plan[] }>("/premium/plans").then((r) => setPlans(r.plans)).catch(() => {});
    return () => { if (timer.current) window.clearTimeout(timer.current); };
  }, []);

  const poll = useCallback((b: Buying, checkoutId: string, tries = 0) => {
    const path = b.kind === "coins" ? `/coins/buy/status/${checkoutId}` : `/premium/mpesa/status/${checkoutId}`;
    timer.current = window.setTimeout(async () => {
      try {
        const r = await api<{ status: string }>(path);
        if (r.status === "completed") {
          setState("done");
          setMsg(b.kind === "coins" ? "Coins added." : "You're subscribed. Posting and link-ups are free.");
          refresh();
          return;
        }
        if (r.status === "failed") {
          setState("failed");
          setMsg("The payment didn't go through. You were not charged.");
          return;
        }
      } catch { /* keep trying */ }
      if (tries >= 40) {
        setState("failed");
        setMsg("Not confirmed yet. If you were charged, your coins are on the way.");
        return;
      }
      poll(b, checkoutId, tries + 1);
    }, 3000);
  }, [refresh]);

  async function pay(e: React.FormEvent) {
    e.preventDefault();
    if (!buying) return;
    setState("sending");
    setMsg("");
    try {
      const r =
        buying.kind === "coins"
          ? await api<{ checkout_request_id: string; message: string }>("/coins/buy/mpesa", {
              body: { package_id: buying.id, phone_number: phone.trim() },
            })
          : await api<{ checkout_request_id: string; message: string }>("/premium/mpesa", {
              body: { plan_id: buying.id, phone_number: phone.trim() },
            });
      setState("waiting");
      setMsg(r.message || "Check your phone and enter your M-Pesa PIN.");
      poll(buying, r.checkout_request_id);
    } catch (err) {
      setState("failed");
      setMsg((err as Error).message);
    }
  }

  const planPrice = (p: Plan) => (mpesa ? `KES ${p.kes}` : p.usd_display || "");

  function close() {
    if (timer.current) window.clearTimeout(timer.current);
    setBuying(null);
    setMethod(null);
    setState("idle");
    setMsg("");
  }

  return (
    <div className="pad cx">
      <section className="cx-hero">
        <span>Your coins</span>
        <strong>{user?.coin_balance ?? 0}</strong>
        <p>Coins open doors.</p>
      </section>

      <h2 className="sec">Get coins</h2>
      <div className="cx-packs">
        {packs.map((p) => (
          <button key={p.id} className={`cx-pack${p.tag ? " hot" : ""}`} onClick={() => setBuying({ kind: "coins", id: p.id, title: `${p.coins} coins`, price: p.display_price })}>
            {p.tag ? <em>{p.tag}</em> : null}
            <strong>{p.coins}</strong>
            <span>coins</span>
            <small>{perk(p.coins)}</small>
            <b>{p.display_price}</b>
          </button>
        ))}
      </div>

      {plans.length ? (
        <section className="cx-prem" id="premium">
          <div className="cx-prem-head">
            <Crown size={22} strokeWidth={2} aria-hidden />
            <div>
              <b>{user?.is_premium ? "You're premium" : "Go unlimited"}</b>
              <small>{user?.is_premium && user.premium_until ? `Until ${new Date(user.premium_until).toLocaleDateString(undefined, { day: "numeric", month: "long" })}. A new plan adds time.` : "Post and link up free. No coins needed."}</small>
            </div>
          </div>
          {plans.map((p) => (
            <button key={p.id} className="cx-plan" onClick={() => setBuying({ kind: "premium", id: p.id, title: `Premium, ${p.label}`, price: planPrice(p) })}>
              <span className="grow"><b>{p.label}</b><small>{p.days} days</small></span>
              {p.save ? <em>{p.save}</em> : null}
              <strong>{planPrice(p)}</strong>
            </button>
          ))}
        </section>
      ) : null}

      {buying ? (
        <div className="sheet-back" onClick={close}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <h3>{buying.title} · {buying.price}</h3>
            {method === null ? (
              <>
                <p className="muted small">Choose how to pay</p>
                <div className="cx-methods">
                  {methods(mpesa).map((m) => (
                    <button key={m.id} type="button" className="cx-method" disabled={!m.on} onClick={() => setMethod(m.id)}>
                      <span className="grow"><b>{m.name}</b>{m.note ? <small>{m.note}</small> : null}</span>
                      <span className="pay-logos">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {m.logos.map((l) => <img key={l} src={`/pay/${l}.svg`} alt={LOGO_ALT[l]} />)}
                      </span>
                    </button>
                  ))}
                </div>
              </>
            ) : state === "idle" || state === "sending" ? (
              <form onSubmit={pay} className="form">
                <label className="field">M-Pesa number
                  <input inputMode="tel" required placeholder="07XX XXX XXX" value={phone} onChange={(e) => setPhone(e.target.value)} />
                </label>
                <button className="btn" disabled={state === "sending"}>{state === "sending" ? "Sending…" : "Send M-Pesa prompt"}</button>
                <button type="button" className="pill ghost" onClick={() => setMethod(null)}>Back</button>
              </form>
            ) : (
              <>
                <p>{msg}</p>
                {state === "waiting" ? <p className="muted small">Waiting for confirmation…</p> : null}
                <div className="row">
                  {state === "failed" ? <button className="pill" onClick={() => { setState("idle"); setMsg(""); }}>Try again</button> : null}
                  <button className="pill ghost" onClick={close}>{state === "done" ? "Done" : "Close"}</button>
                </div>
              </>
            )}
            {state === "idle" && msg ? <div className="err">{msg}</div> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

// What a pack buys, in the things people actually do.
const POST_COST = 3;
const LINKUP_COST = 6;
function perk(coins: number): string {
  const links = Math.floor(coins / LINKUP_COST);
  if (links > 0) return `${links} link up${links > 1 ? "s" : ""}`;
  const posts = Math.floor(coins / POST_COST);
  return `${posts} post${posts > 1 ? "s" : ""}`;
}

type Method = { id: "mpesa" | "card" | "paypal"; name: string; logos: string[]; on: boolean; note?: string };

const LOGO_ALT: Record<string, string> = { mpesa: "M-Pesa", visa: "Visa", mastercard: "Mastercard", amex: "American Express", paypal: "PayPal" };

// M-Pesa shows only where it's offered. Card works in the app; on the website it's coming.
function methods(mpesa: boolean): Method[] {
  return [
    ...(mpesa ? [{ id: "mpesa" as const, name: "M-Pesa", logos: ["mpesa"], on: true }] : []),
    { id: "card", name: "Card", logos: ["visa", "mastercard", "amex"], on: false, note: "In the app now. Here soon." },
    { id: "paypal", name: "PayPal", logos: ["paypal"], on: false, note: "Soon" },
  ];
}

export default function CoinsPage() {
  return (
    <AppShell title="Coins & Premium" back="/settings">
      <Inner />
    </AppShell>
  );
}
