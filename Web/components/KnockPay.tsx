"use client";
/** Knock: holds the Link Up fee and puts the knock on their list. Let in opens the chat; a pass or
 * no answer in 7 days returns the coins. Short on coins, it opens a pay sheet with the smallest pack
 * that covers it (M-Pesa), then sends the knock. Backend: POST /unlock-requests. */
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError, COST } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useConfirm } from "@/lib/confirm";
import Sheet from "./Sheet";
import { markLinked } from "./LinkedUp";
import { markKnocked } from "@/lib/knocked";
import { canAskPush, markPushAsked, turnOnPush } from "@/lib/pushAsk";

type Pack = { id: string; coins: number; display_price: string };
/** `kind: "person"`: a knock on someone with no drop, so `id` is their user id. */
type Target = { id: string; anonymous_name?: string | null; kind?: string | null; ask?: boolean };
const PHONE_KEY = "anonixx.mpesa.phone";

export function useKnock(onToast?: (m: string) => void) {
  const router = useRouter();
  const { user, refresh } = useAuth();
  const [busy, setBusy] = useState("");
  const [pay, setPay] = useState<Target | null>(null);
  const confirm = useConfirm();

  const payIn = useCallback(async (post: Target) => {
    if (busy) return;
    setBusy(post.id);
    try {
      const person = post.kind === "person";
      const viaProfile = !person && !!post.kind && post.kind !== "hookup";
      const r = await api<{ connection_id?: string; status?: string; already?: boolean; already_unlocked?: boolean }>("/unlock-requests", {
        body: { target_type: person ? "user" : "drop", target_id: post.id, payment_method: "coins", ...(viaProfile ? { via_profile: true } : {}) },
      });
      refresh();
      if (r.connection_id) {
        if (!r.already_unlocked) markLinked(r.connection_id);
        router.push(`/chat/${r.connection_id}`);
      }
      else if (r.status === "pending") {
        markKnocked(post.id);
        const who = post.anonymous_name || "They";
        const ask = !r.already && await canAskPush();
        if (ask) markPushAsked();
        const yes = await confirm({
          title: r.already ? "Already sent." : "Knock sent.",
          message: r.already ? `Waiting for ${who} to answer.`
            : user?.is_premium ? `${who} decides.` : `${who} decides. No answer in 7 days, your coins come back.`,
          icon: "sent",
          tone: "success",
          confirmLabel: ask ? "Tell me when they answer" : "See my knocks",
          cancelLabel: "Done",
        });
        if (yes && ask) await turnOnPush(onToast);
        else if (yes) router.push("/inbox?tab=sent");
      }
    } catch (e) {
      if (e instanceof ApiError && e.code === "coins_short") setPay(post);
      else onToast?.((e as Error).message);
    } finally {
      setBusy("");
    }
  }, [busy, refresh, router, onToast, confirm, user?.is_premium]);

  const knock = useCallback(async (post: Target) => {
    if (busy) return;
    const cost = user?.is_premium ? 0 : COST.linkUp;
    const balance = user?.coin_balance ?? 0;
    const name = post.anonymous_name || "them";
    const ok = await confirm({
      title: `Link up with ${name}?`,
      icon: "coins",
      message: cost
        ? `Your knock goes to ${name}. If they don't let you in within 7 days, your coins come back.`
        : `Free for you. Your knock goes to ${name}.`,
      detail: cost ? (
        <>
          <div className="cf-row"><span>Link Up</span><b className="cf-cost">{cost} coins</b></div>
          <div className="cf-row"><span>Your balance</span><b>{balance} coins</b></div>
        </>
      ) : undefined,
      confirmLabel: cost ? `Knock · ${cost} coins` : "Knock",
    });
    if (ok) await payIn(post);
  }, [busy, user?.is_premium, user?.coin_balance, confirm, payIn]);

  /** From a profile: their live post, else their latest confession, else them. Already linked opens the chat. */
  const knockPerson = useCallback(async (userId: string, name?: string | null) => {
    const who = name || "They";
    try {
      const t = await api<{ connection_id: string | null; post: Target | null; person?: boolean }>(`/chat-profile/${userId}/knock-target`);
      if (t.connection_id) { router.push(`/chat/${t.connection_id}`); return; }
      const target = t.post || (t.person ? { id: userId, kind: "person", anonymous_name: name } : null);
      if (target) await knock(target);
      else onToast?.(`${who} isn't taking Knocks right now.`);
    } catch (e) {
      onToast?.((e as Error).message);
    }
  }, [knock, onToast, router]);

  const ui = (
    <>
      {pay ? <PaySheet need={Math.max(1, COST.linkUp - (user?.coin_balance ?? 0))} name={pay.anonymous_name ?? null} onClose={() => setPay(null)} onPaid={() => { const p = pay; setPay(null); payIn(p); }} /> : null}
    </>
  );
  return { knock, knockPerson, busy, ui };
}

function PaySheet({ need, name, onClose, onPaid }: { need: number; name: string | null; onClose: () => void; onPaid: () => void }) {
  const { refresh } = useAuth();
  const [pack, setPack] = useState<Pack | null>(null);
  const [mpesa, setMpesa] = useState<boolean | null>(null);
  const [phone, setPhone] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "waiting" | "failed">("idle");
  const [msg, setMsg] = useState("");
  const timer = useRef<number | null>(null);

  useEffect(() => {
    try { setPhone(localStorage.getItem(PHONE_KEY) || ""); } catch { /* ignore */ }
    api<{ show_mpesa: boolean; packages: Pack[] }>("/geo/config").then((r) => {
      setMpesa(Boolean(r.show_mpesa));
      const fits = [...r.packages].sort((a, b) => a.coins - b.coins);
      setPack(fits.find((p) => p.coins >= need) || fits[fits.length - 1] || null);
    }).catch(() => setMpesa(false));
    return () => { if (timer.current) window.clearTimeout(timer.current); };
  }, [need]);

  const poll = (id: string, tries = 0) => {
    timer.current = window.setTimeout(async () => {
      try {
        const r = await api<{ status: string }>(`/coins/buy/status/${id}`);
        if (r.status === "completed") { await refresh(); onPaid(); return; }
        if (r.status === "failed") { setState("failed"); setMsg("The payment didn't go through. You were not charged."); return; }
      } catch { /* keep trying */ }
      if (tries >= 40) { setState("failed"); setMsg("Not confirmed yet. If you were charged, your coins are on the way."); return; }
      poll(id, tries + 1);
    }, 3000);
  };

  async function go(e: React.FormEvent) {
    e.preventDefault();
    if (!pack) return;
    setState("sending");
    setMsg("");
    try {
      try { localStorage.setItem(PHONE_KEY, phone.trim()); } catch { /* ignore */ }
      const r = await api<{ checkout_request_id: string; message?: string }>("/coins/buy/mpesa", { body: { package_id: pack.id, phone_number: phone.trim() } });
      setState("waiting");
      setMsg("Check your phone and enter your M-Pesa PIN. Your knock goes as soon as it's paid.");
      poll(r.checkout_request_id);
    } catch (err) {
      setState("failed");
      setMsg((err as Error).message);
    }
  }

  return (
    <Sheet onClose={onClose}>
      <form className="kp" onSubmit={go}>
        <h3>Link up with {name || "them"}</h3>
        <p className="muted small">Link Up is {COST.linkUp} coins. They decide. No answer in 7 days, your coins come back.</p>
        {mpesa === null ? <p className="muted small">Loading…</p> : mpesa && pack ? (
          <>
            <input className="hk-field" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="M-Pesa number, 07…" aria-label="M-Pesa number" required disabled={state === "waiting"} />
            <button className="btn" disabled={state === "sending" || state === "waiting" || phone.trim().length < 9}>
              {state === "sending" ? "Sending…" : state === "waiting" ? "Waiting for your PIN…" : `Pay ${pack.display_price} and go in`}
            </button>
            <p className="muted small">Adds {pack.coins} coins. The rest stay in your wallet.</p>
          </>
        ) : (
          <a className="btn" href="/coins">Get coins</a>
        )}
        {msg ? <p className={state === "failed" ? "hk-missing" : "muted small"}>{msg}</p> : null}
      </form>
    </Sheet>
  );
}
