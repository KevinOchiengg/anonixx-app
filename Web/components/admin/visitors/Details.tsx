"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { fmtDate, kindLabel } from "@/components/admin/bits";
import { LineChart } from "@/components/admin/charts";
import { Bars, PageLink, ago, country, dur, flag, type Row } from "./shared";
import { usePaged } from "@/components/admin/bits";

type PageStats = {
  path: string; days: number;
  summary: { views: number; visitors: number; landings: number; avg_seconds: number; exit_rate: number };
  series: { labels: string[]; visitors: number[]; views: number[] };
  referrers: Row[]; countries: Row[]; devices: Row[]; clicks: Row[]; searches: Row[];
  came_from: Row[]; went_to: Row[];
  drop: { teaser: string; kind: string; created_at: string | null } | null;
};

export type Visitor = {
  vid: string; first_seen: string | null; last_seen: string | null; country: string | null; device: string | null;
  browser: string | null; views: number; sessions: number; first_path: string | null; first_ref: string | null;
  last_path: string | null; signed_up: boolean; signed_in: boolean;
};
type DropCard = { id: string; teaser: string; kind: string | null; mood: string | null; seconds?: number };
type Profile = {
  account: {
    id: string; username: string | null; anonymous_name: string | null; email: string | null; gender: string | null; age: number | null;
    country: string | null; area: string | null; joined: string | null; premium: boolean; coins: number; signed_up_via: string | null;
  } | null;
  brought_by: { site: string; campaign: string | null; page: string | null; drop: DropCard | null };
  loves: { liked: DropCard[]; saved: DropCard[]; stayed_on: DropCard[] };
  place: { country: string | null; region: string | null; city: string | null; tz: string | null; device: string | null; browser: string | null };
  activity: { visits: number; pages: number; drops_opened: number; time_on_site: number; first_seen: string | null; last_seen: string | null; searches: string[] };
};
export type Journey = {
  visitor: Visitor & { first_utm?: Record<string, string> };
  events: { type: string; path: string; created_at: string; q?: string; target?: string; ms?: number; ref?: string; results?: number }[];
  profile?: Profile;
};

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="adm-field"><small className="muted">{label}</small><span>{children ?? "—"}</span></div>;
}

function Drops({ title, rows, pick, empty }: { title: string; rows: DropCard[]; pick: (p: string) => void; empty: string }) {
  return (
    <div>
      <h3>{title}</h3>
      {rows.length ? rows.map((d) => (
        <div key={d.id} className="adm-dropline">
          <button type="button" className="adm-linkbtn adm-clip" title={d.teaser} onClick={() => pick(`/drop/${d.id}`)}>{d.teaser}</button>
          <small className="muted">{kindLabel(d.kind)}{d.mood ? ` · ${d.mood}` : ""}{d.seconds ? ` · ${dur(d.seconds)}` : ""}</small>
        </div>
      )) : <p className="muted small">{empty}</p>}
    </div>
  );
}

export function PageDetail({ path, days, onClose, onPick }: { path: string; days: number; onClose: () => void; onPick: (p: string) => void }) {
  const [d, setD] = useState<PageStats | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    setD(null);
    setError("");
    api<PageStats>(`/admin/visitors/page?path=${encodeURIComponent(path)}&days=${days}`)
      .then((r) => { if (live) setD(r); })
      .catch((e) => { if (live) setError((e as Error).message); });
    return () => { live = false; };
  }, [path, days]);

  return (
    <div className="adm-modal" onClick={onClose}>
      <div className="adm-pagedetail" onClick={(e) => e.stopPropagation()}>
        <div className="adm-panel-head">
          <div>
            <h3 className="adm-clip">{path}</h3>
            <p className="muted small">{days === 1 ? "Today" : `Last ${days} days`}</p>
          </div>
          <div className="adm-chips">
            <Link href={path} className="adm-btn">Open page</Link>
            <button type="button" className="adm-btn" onClick={onClose}>Close</button>
          </div>
        </div>
        {error ? <p className="err">{error}</p> : !d ? <p className="muted small">Loading…</p> : (
          <>
            {d.drop ? (
              <p className="adm-note">“{d.drop.teaser}”<br /><small className="muted">{kindLabel(d.drop.kind)}</small></p>
            ) : null}
            <div className="adm-kpis">
              {([
                ["Views", d.summary.views],
                ["Visitors", d.summary.visitors],
                ["Avg time", dur(d.summary.avg_seconds)],
                ["Landed here first", d.summary.landings],
                ["Left the site here", `${d.summary.exit_rate}%`],
              ] as [string, string | number][]).map(([l, v]) => (
                <div key={l} className="adm-kpi" style={{ "--k": "#3B82F6" } as React.CSSProperties}>
                  <span className="v">{v}</span><span className="l">{l}</span>
                </div>
              ))}
            </div>
            <LineChart
              labels={d.series.labels}
              height={180}
              series={[
                { name: "Visitors", color: "#3B82F6", values: d.series.visitors },
                { name: "Views", color: "#FF634A", values: d.series.views },
              ]}
            />
            <div className="adm-pd-grid">
              <div><h3>Came from</h3><Bars rows={d.came_from} color="#8B5CF6" empty="Mostly arrived here first." onPick={onPick} /></div>
              <div><h3>Went next</h3><Bars rows={d.went_to} color="#34d399" empty="Nobody moved on yet." onPick={onPick} /></div>
              <div><h3>Sites that sent people</h3><Bars rows={d.referrers} color="#34d399" empty="Direct visits only." /></div>
              <div><h3>Clicked here</h3><Bars rows={d.clicks} color="#8B5CF6" empty="No key clicks yet." /></div>
              <div><h3>Countries</h3><Bars rows={d.countries} color="#3B82F6" label={(k) => `${flag(k)} ${country(k)}`} empty="—" /></div>
              <div><h3>Devices</h3><Bars rows={d.devices} color="#F59E0B" empty="—" /></div>
              {d.searches.length ? <div><h3>Searched here</h3><Bars rows={d.searches} color="#8B5CF6" empty="" /></div> : null}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** One visitor's path through the site, step by step. */
export function JourneyModal({ open, onClose, pick }: { open: Journey; onClose: () => void; pick: (p: string) => void }) {
  const pg = usePaged(open.events, { size: 30, text: (e) => e.type });
  const [showSteps, setShowSteps] = useState(false);
  const p = open.profile;
  const a = p?.account;
  return (
    <div className="adm-modal" onClick={() => onClose()}>
      <div onClick={(e) => e.stopPropagation()}>
        <div className="adm-panel-head">
          <h3>Visitor #{open.visitor.vid.slice(0, 6)}</h3>
          <button type="button" className="adm-btn" onClick={() => onClose()}>Close</button>
        </div>
        {p ? (
          <div className="adm-profile">
            <section>
              <h3>Account</h3>
              {a ? (
                <div className="adm-fields">
                  <Field label="Username"><Link href={`/admin/users/${a.id}`}>{a.username || a.anonymous_name || a.id.slice(-6)}</Link></Field>
                  <Field label="Email">{a.email}</Field>
                  <Field label="Gender · age">{[a.gender, a.age].filter(Boolean).join(" · ") || "—"}</Field>
                  <Field label="Country of origin">{a.country}</Field>
                  {a.area ? <Field label="Area">{a.area}</Field> : null}
                  <Field label="Joined">{fmtDate(a.joined)}{a.signed_up_via ? ` · via ${a.signed_up_via}` : ""}</Field>
                  <Field label="Money">{a.premium ? "Premium · " : ""}{a.coins} coins</Field>
                </div>
              ) : <p className="muted small">Not signed in on this browser yet.</p>}
            </section>
            <section>
              <h3>Brought here by</h3>
              <div className="adm-fields">
                <Field label="Site">{p.brought_by.site}{p.brought_by.campaign ? ` · campaign ${p.brought_by.campaign}` : ""}</Field>
                <Field label="First page">{p.brought_by.drop ? (
                  <button type="button" className="adm-linkbtn adm-clip" title={p.brought_by.drop.teaser} onClick={() => pick(`/drop/${p.brought_by.drop!.id}`)}>{p.brought_by.drop.teaser}</button>
                ) : p.brought_by.page ? <PageLink path={p.brought_by.page} onPick={pick} /> : "—"}</Field>
              </div>
            </section>
            <section>
              <h3>Where</h3>
              <div className="adm-fields">
                <Field label="Location now">{flag(p.place.country)} {[p.place.city, country(p.place.country)].filter(Boolean).join(", ")}</Field>
                <Field label="Local time zone">{p.place.tz}</Field>
                <Field label="Device">{[p.place.device, p.place.browser].filter(Boolean).join(" · ")}</Field>
              </div>
            </section>
            <section>
              <h3>Activity</h3>
              <div className="adm-fields">
                <Field label="Visits">{p.activity.visits}</Field>
                <Field label="Pages · drops opened">{p.activity.pages} · {p.activity.drops_opened}</Field>
                <Field label="Time on site">{dur(p.activity.time_on_site)}</Field>
                <Field label="First · last seen">{ago(p.activity.first_seen)} · {ago(p.activity.last_seen)}</Field>
                {p.activity.searches.length ? <Field label="Searched">{p.activity.searches.join(", ")}</Field> : null}
              </div>
            </section>
            <div className="adm-pd-grid">
              {a ? <Drops title="Loved" rows={p.loves.liked} pick={pick} empty="No likes yet." /> : null}
              {a ? <Drops title="Saved" rows={p.loves.saved} pick={pick} empty="Nothing saved yet." /> : null}
              <Drops title="Stayed on longest" rows={p.loves.stayed_on} pick={pick} empty="No time on drops yet." />
            </div>
          </div>
        ) : (
          <p className="muted small">
            {flag(open.visitor.country)} {country(open.visitor.country)} · {open.visitor.device} · first seen {fmtDate(open.visitor.first_seen)} · came from {open.visitor.first_ref || "direct"}
          </p>
        )}
        <div className="adm-more">
          <button type="button" className="adm-btn" onClick={() => setShowSteps((v) => !v)}>{showSteps ? "Hide" : "Show"} every step ({open.events.length})</button>
        </div>
        {showSteps ? <><ul className="adm-journey">
          {pg.rows.map((e, i) => (
            <li key={i}>
              <small>{ago(e.created_at)}</small>
              <b>{e.type}</b>
              <span>
                {e.type === "search" ? `“${e.q || ""}”${e.results === 0 ? " · nothing found" : ""}`
                  : e.type === "click" ? e.target
                  : e.type === "leave" ? <><PageLink path={e.path} onPick={pick} /> · {dur(Math.round((e.ms || 0) / 1000))}</>
                  : <PageLink path={e.path} onPick={pick} />}
                {e.ref ? <small> · from {e.ref}</small> : null}
              </span>
            </li>
          ))}
        </ul>{pg.tools}</> : null}
      </div>
        </div>
  );
}
