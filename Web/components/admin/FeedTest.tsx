"use client";
// Smart feed vs the old one (backend utils/ranker.py, GET /admin/feed-ab). Super admins only.
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Badge } from "./bits";

type Group = { viewers: number; minutes_per_viewer_day: number; drops_per_viewer_day: number; active_days_per_viewer: number };
type Ab = { days: number; groups: { old?: Group; new?: Group } };

const RANGES = [7, 30] as const;
const MIN_VIEWERS = 100;

const ROWS: { key: keyof Group; label: string }[] = [
  { key: "minutes_per_viewer_day", label: "Minutes watched a day" },
  { key: "drops_per_viewer_day", label: "Drops seen a day" },
  { key: "active_days_per_viewer", label: "Days they came back" },
  { key: "viewers", label: "Viewers" },
];

const change = (a?: number, b?: number) => (a && b !== undefined ? Math.round(((b - a) / a) * 100) : null);

export default function FeedTest() {
  const [days, setDays] = useState<(typeof RANGES)[number]>(7);
  const [d, setD] = useState<Ab | null>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    let live = true;
    api<Ab>(`/admin/feed-ab?days=${days}`).then((r) => { if (live) setD(r); }).catch(() => { if (live) setHidden(true); });
    return () => { live = false; };
  }, [days]);

  if (hidden) return null;
  const old = d?.groups.old;
  const fresh = d?.groups.new;
  const watch = change(old?.minutes_per_viewer_day, fresh?.minutes_per_viewer_day);
  const enough = (old?.viewers ?? 0) >= MIN_VIEWERS && (fresh?.viewers ?? 0) >= MIN_VIEWERS;

  return (
    <div className="adm-panel w4">
      <div className="adm-panel-head">
        <h3>Feed test</h3>
        <div className="adm-seg-sm">
          {RANGES.map((r) => <button key={r} type="button" className={days === r ? "on" : ""} onClick={() => setDays(r)}>{r}d</button>)}
        </div>
      </div>
      {!d ? <p className="muted small">Loading…</p> : !old && !fresh ? <p className="adm-empty">No feed visits yet.</p> : (
        <>
          <p className="small">
            {!enough ? <Badge tone="warn">Too early</Badge>
              : watch === null ? null
              : <Badge tone={watch > 0 ? "ok" : watch < 0 ? "bad" : undefined}>{watch > 0 ? "Smart feed winning" : watch < 0 ? "Old feed winning" : "Tied"}</Badge>}
            {" "}
            <span className="muted">{enough ? `Watch time ${watch !== null && watch > 0 ? "+" : ""}${watch ?? 0}% on the smart feed.` : `Needs ${MIN_VIEWERS}+ viewers on each side.`}</span>
          </p>
          <table className="adm-table">
            <thead><tr><th /><th>Old</th><th>Smart</th></tr></thead>
            <tbody>
              {ROWS.map((r) => (
                <tr key={r.key}><td>{r.label}</td><td>{old?.[r.key] ?? "—"}</td><td>{fresh?.[r.key] ?? "—"}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
