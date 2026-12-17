"use client";
import { useKept } from "@/lib/pageMemory";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { X } from "lucide-react";
import { useAdminRole } from "@/components/admin/AdminShell";
import { AllClear, Badge, PageHead, Pager, fmtDate } from "@/components/admin/bits";
import { askConfirm, askPrompt } from "@/lib/confirm";

type U = {
  id: string; email: string | null; username: string | null; anonymous_name: string | null;
  is_active: boolean; is_admin: boolean; is_super_admin: boolean; is_verified: boolean; is_premium: boolean;
  coin_balance: number; created_at: string | null; last_login: string | null;
};
type Page = { total: number; skip: number; limit: number; users: U[] };
const LIMIT = 20;
const FILTERS = [["", "All"], ["verified", "Verified"], ["premium", "Premium"], ["banned", "Banned"], ["admins", "Admins"]] as const;

export default function AdminUsers() {
  const { isSuper } = useAdminRole();
  const [q, setQ] = useKept("q", "");
  const [search, setSearch] = useKept("search", "");
  useEffect(() => {
    const q0 = new URLSearchParams(window.location.search).get("q");
    if (q0) { setQ(q0); setSearch(q0); }
  }, []);
  const [skip, setSkip] = useKept("skip", 0);
  const [status, setStatus] = useKept<string>("status", "");
  const [data, setData] = useState<Page | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null); // the one row whose actions are expanded
  const openCell = useRef<HTMLTableCellElement | null>(null);

  // A click anywhere outside the open Actions cell, or Esc, folds it back.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (openCell.current && !openCell.current.contains(e.target as Node)) setOpen(null);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(null); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const load = useCallback(async () => {
    try {
      const p = new URLSearchParams({ skip: String(skip), limit: String(LIMIT) });
      if (search) p.set("search", search);
      if (status) p.set("status", status);
      setData(await api<Page>(`/admin/users?${p}`));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [skip, search, status]);

  useEffect(() => { load(); }, [load]);

  async function run(id: string, fn: () => Promise<unknown>) {
    setBusy(id);
    setError("");
    try { await fn(); await load(); } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  }

  const toggle = (u: U, path: "ban" | "verify" | "admin") => run(u.id, () => api(`/admin/users/${u.id}/${path}`, { method: "PATCH" }));

  const remove = async (u: U) => {
    if (!(await askConfirm({ title: `Delete ${u.anonymous_name || u.email}?`, message: "Their account and posts are removed. This can't be undone.", confirmLabel: "Delete", tone: "danger", icon: "delete" }))) return;
    run(u.id, () => api(`/admin/users/${u.id}`, { method: "DELETE" }));
  };

  const coins = async (u: U) => {
    const v = await askPrompt({
      title: `Coins for ${u.anonymous_name || u.email}`,
      message: `Balance: ${u.coin_balance}. A negative amount takes coins away.`,
      icon: "coins",
      confirmLabel: "Apply",
      fields: [
        { name: "amount", label: "Amount", type: "number", placeholder: "e.g. 50 or -20", maxLength: 7 },
        { name: "reason", label: "Reason (shown in their history)", placeholder: "Refund for a failed Link Up", maxLength: 120 },
      ],
      validate: ({ amount, reason }) =>
        !/^-?\d+$/.test(amount) || Number(amount) === 0 ? "Enter a whole number that isn't zero."
        : !reason ? "A reason is required." : null,
    });
    if (!v) return;
    run(u.id, () => api(`/admin/users/${u.id}/coins`, { body: { amount: Number(v.amount), reason: v.reason } }));
  };

  return (
    <>
      <PageHead title="Users" sub={data ? `${data.total.toLocaleString()} ${status ? FILTERS.find(([k]) => k === status)?.[1].toLowerCase() : ""} people. Manage opens ban, verify and coins.` : "Find anyone by email or name."} />
      <form className="adm-search" onSubmit={(e) => { e.preventDefault(); setSkip(0); setSearch(q.trim()); }}>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Email, username or anonymous name" aria-label="Search users" />
        <button className="adm-btn primary">Search</button>
      </form>
      <div className="adm-tabs" role="group" aria-label="Show">
        {FILTERS.map(([k, l]) => (
          <button key={k} type="button" className={status === k ? "on" : ""} aria-pressed={status === k} onClick={() => { setSkip(0); setStatus(k); }}>{l}</button>
        ))}
      </div>
      {error ? <p className="err">{error}</p> : null}
      {!data ? <p className="muted">Loading…</p> : data.users.length === 0 ? <AllClear text="No one matches. Try another name or filter." /> : (
        <div className="adm-scroll">
          <table className="adm-table adm-users">
            <thead>
              <tr><th>User</th><th>Status</th><th>Coins</th><th>Joined</th><th>Last login</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {data.users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <Link href={`/admin/users/${u.id}`}><b>{u.anonymous_name || u.username || "—"}</b></Link>
                    <div className="muted small">{u.email}</div>
                  </td>
                  <td className="adm-chips">
                    {!u.is_active ? <Badge tone="bad">banned</Badge> : null}
                    {u.is_super_admin ? <Badge tone="warn">super admin</Badge> : u.is_admin ? <Badge tone="warn">admin</Badge> : null}
                    {u.is_verified ? <Badge tone="ok">verified</Badge> : null}
                    {u.is_premium ? <Badge>premium</Badge> : null}
                  </td>
                  <td>{u.coin_balance}</td>
                  <td className="small">{fmtDate(u.created_at)}</td>
                  <td className="small">{fmtDate(u.last_login)}</td>
                  <td ref={open === u.id ? openCell : undefined}>
                    <button
                      className="adm-btn adm-toggle"
                      aria-expanded={open === u.id}
                      onClick={() => setOpen(open === u.id ? null : u.id)}
                    >
                      {busy === u.id ? "Working…" : "Manage"} <span aria-hidden>{open === u.id ? "▴" : "▾"}</span>
                    </button>
                    {/* Opens inside this cell, so the user's own row grows and shrinks. */}
                    {open === u.id ? (
                      <div className="adm-menu">
                        <div className="adm-menu-head">
                          <span>Actions</span>
                          <button type="button" className="adm-menu-x" aria-label="Close" onClick={() => setOpen(null)}><X size={20} strokeWidth={2} aria-hidden /></button>
                        </div>
                        <button disabled={busy === u.id} onClick={() => toggle(u, "ban")}>{u.is_active ? "Ban" : "Unban"}</button>
                        <button disabled={busy === u.id} onClick={() => toggle(u, "verify")}>{u.is_verified ? "Unverify" : "Verify"}</button>
                        {isSuper ? (
                          <>
                            <button disabled={busy === u.id} onClick={() => coins(u)}>Coins</button>
                            <button disabled={busy === u.id} onClick={() => toggle(u, "admin")}>{u.is_admin ? "Remove admin" : "Make admin"}</button>
                            <button className="danger" disabled={busy === u.id} onClick={() => remove(u)}>Delete</button>
                          </>
                        ) : null}
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data ? <Pager skip={data.skip} limit={data.limit} total={data.total} onSkip={setSkip} /> : null}
    </>
  );
}
