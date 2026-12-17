"use client";
import { useKept } from "@/lib/pageMemory";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { AllClear, Badge, PageHead, Pager, Tabs, fmtDate, useTab } from "@/components/admin/bits";
import { useNeeds } from "@/components/admin/AdminShell";
import DeceptionReports from "@/components/admin/DeceptionReports";
import MediaReview from "@/components/admin/MediaReview";
import AdminMedia, { type DropMedia } from "@/components/admin/AdminMedia";
import { askConfirm } from "@/lib/confirm";

type D = DropMedia & {
  id: string; sender_id: string | null; confession: string; media_type: string | null;
  report_count: number; moderation_status: string | null; flagged_at: string | null; created_at: string | null;
  risk: { score: number; category: string; reason: string; by: "ai" | "rules" } | null;
};

const riskTone = (n: number) => (n >= 70 ? "hi" : n >= 40 ? "mid" : "lo");
type Page = { total: number; skip: number; limit: number; drops: D[] };
const LIMIT = 20;
const VIEWS = ["photos & videos", "flagged posts", "deception"] as const;

export default function AdminModeration() {
  const [view, setView] = useTab(VIEWS);
  const [skip, setSkip] = useKept("skip", 0);
  const [data, setData] = useState<Page | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const needs = useNeeds();

  const load = useCallback(async () => {
    try {
      setData(await api<Page>(`/admin/moderation-queue?skip=${skip}&limit=${LIMIT}`));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [skip]);

  useEffect(() => { load(); }, [load]);

  async function act(d: D, kind: "dismiss" | "delete") {
    if (kind === "delete" && !(await askConfirm({ title: "Delete this post?", message: "It's removed for everyone. This can't be undone.", confirmLabel: "Delete", tone: "danger", icon: "delete" }))) return;
    setBusy(d.id);
    try {
      if (kind === "dismiss") await api(`/admin/drops/${d.id}/dismiss`, { method: "PATCH" });
      else await api(`/admin/drops/${d.id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <PageHead title="Moderation" sub="What members uploaded and what people reported. You make the call.">
        {view !== "flagged posts" ? null : <button className="adm-btn" disabled={busy === "score"} onClick={async () => { setBusy("score"); try { await api("/admin/moderation-queue/score", { method: "POST" }); await load(); } catch (e) { setError((e as Error).message); } finally { setBusy(null); } }}>{busy === "score" ? "Scoring…" : "Score now"}</button>}
      </PageHead>
      <Tabs value={view} options={VIEWS} onChange={setView}
        counts={{ "photos & videos": needs?.media, "flagged posts": needs?.flagged, deception: needs?.deception }} />
      {view === "deception" ? <DeceptionReports /> : view === "photos & videos" ? <MediaReview /> : <>
      <p className="muted small">Flagged by reports or hidden for self-harm concern, riskiest first. The risk score is a first read; you make the call. Dismiss keeps the post up; delete removes it.</p>
      {error ? <p className="err">{error}</p> : null}
      {!data ? <p className="muted">Loading…</p> : data.drops.length === 0 ? <AllClear text="No flagged posts. All clear." /> : (
        <div className="adm-list">
          {data.drops.map((d) => (
            <div key={d.id} className="adm-card">
              <div className="adm-chips">
                <Badge tone={d.moderation_status === "hidden" ? "bad" : "warn"}>{d.moderation_status}</Badge>
                <Badge tone="bad">{d.report_count} report{d.report_count === 1 ? "" : "s"}</Badge>
                {d.media_type ? <Badge>{d.media_type}</Badge> : null}
                {d.risk ? <span className={`adm-risk ${riskTone(d.risk.score)}`} title={d.risk.by === "ai" ? "AI screening" : "Rule-based estimate"}>risk {d.risk.score} · {d.risk.category.replace(/_/g, " ")}</span> : <span className="adm-risk">not scored yet</span>}
              </div>
              {d.risk ? <p className="muted small">{d.risk.reason}</p> : null}
              <AdminMedia media={d} />
              <p className="adm-text">{d.confession || "[no text]"}</p>
              <div className="adm-foot">
                <span className="muted small">Flagged {fmtDate(d.flagged_at)}</span>
                <div className="adm-actions">
                  <button className="adm-btn" disabled={busy === d.id} onClick={() => act(d, "dismiss")}>Keep it up</button>
                  <button className="adm-btn danger" disabled={busy === d.id} onClick={() => act(d, "delete")}>Delete</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      {data ? <Pager skip={data.skip} limit={data.limit} total={data.total} onSkip={setSkip} /> : null}
      </>}
    </>
  );
}
