"use client";
// An ad's results: views and taps by area, and by version when it has more than one. Totals only.
// Used by My ads and the admin ad cards. Backend: ads.py _report.
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import "@/app/adtargeting.css";

type Report = {
  places: { label: string; views: number; taps: number }[];
  versions: { name: string; title: string; views: number; taps: number; tap_rate: number }[];
};

export default function AdResults({ path }: { path: string }) {
  const [r, setR] = useState<Report | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { api<Report>(path).then(setR).catch((e) => setErr((e as Error).message)); }, [path]);
  if (err) return <p className="err small">{err}</p>;
  if (!r) return <p className="muted small">Loading…</p>;
  const best = r.versions.length ? Math.max(...r.versions.map((v) => v.tap_rate)) : -1;
  return (
    <div className="ad-report">
      {r.versions.length ? (
        <>
          <h4>Versions</h4>
          <table><tbody>
            {r.versions.map((v) => (
              <tr key={v.name} className={v.views && v.tap_rate === best ? "win" : ""}>
                <td>{v.name} · {v.title.split("\n")[0].slice(0, 40)}</td><td>{v.views.toLocaleString()} views</td><td>{v.tap_rate}%</td>
              </tr>
            ))}
          </tbody></table>
        </>
      ) : null}
      <h4>Where people saw it</h4>
      {r.places.length ? (
        <table><tbody>
          {r.places.map((p) => <tr key={p.label}><td>{p.label}</td><td>{p.views.toLocaleString()} views</td><td>{p.taps} taps</td></tr>)}
        </tbody></table>
      ) : <p className="muted small">No views yet.</p>}
    </div>
  );
}
