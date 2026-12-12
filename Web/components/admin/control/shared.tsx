"use client";
import { FileText, MessageSquare, PenLine, TriangleAlert, Zap, type LucideIcon } from "lucide-react";

export type Autonomy = "ask" | "tell" | "silent";
export type Level = "done" | "needs_you" | "failed" | "info";
export type Kind = "report" | "action" | "draft" | "alert" | "note";

export type Agent = {
  key: string; name: string; role: string; days: number[]; hour: number; minute: number; on_demand: boolean;
  autonomy: Autonomy; paused: boolean; open: number; last: { title: string; at: string; level: Level } | null;
};
export type Config = { stopped: boolean; budget_usd: number | null; goal: string; spent_usd: number; spent_month: string | null };
export type Pulse = {
  labels: string[]; metrics: { key: string; label: string }[]; series: Record<string, number[]>;
  anomalies: { key: string; label: string; value: number; avg: number; change: number }[];
};
export type Room = {
  config: Config; agents: Agent[]; red_list: string[]; needs_you: number; actions_24h: number;
  team_open: number; linked: boolean; pulse: Pulse;
};
export type Item = {
  id: string; agent: string; kind: Kind; level: Level; title: string; detail: string | null; link: string | null;
  undo: { type: string; id: string } | null; undone_at: string | null; resolved_at: string | null;
  decision?: string | null; created_at: string;
};
export type Instruction = {
  id: string; to: string; text: string; status: "open" | "working" | "done"; seen_by: string[];
  reply: string | null; replies?: { agent: string; text: string; at: string }[]; created_at: string;
};

export const AUTONOMY: { id: Autonomy; label: string; hint: string }[] = [
  { id: "ask", label: "Ask me", hint: "Asks before every action" },
  { id: "tell", label: "Do & tell", hint: "Acts, then tells you, with undo" },
  { id: "silent", label: "Autopilot", hint: "Acts and only reports" },
];

export const KIND_ICON: Record<Kind, LucideIcon> = { report: FileText, action: Zap, draft: PenLine, alert: TriangleAlert, note: MessageSquare };

const HUES = [12, 340, 280, 220, 190, 160, 40, 300, 250, 100];
export function hue(key: string) {
  let h = 0;
  for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return HUES[h % HUES.length];
}

export function AgentFace({ name, id, size = 40 }: { name: string; id: string; size?: number }) {
  const initials = name.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  return (
    <span className="ctl-face" style={{ width: size, height: size, fontSize: size * 0.36, ["--h" as string]: hue(id) }} aria-hidden>
      {initials}
    </span>
  );
}

export function Spark({ data, up = true }: { data: number[]; up?: boolean }) {
  if (data.length < 2) return null;
  const max = Math.max(...data, 1);
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * 100},${30 - (v / max) * 26 - 2}`).join(" ");
  return (
    <svg className={`ctl-spark${up ? "" : " down"}`} viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden>
      <polyline points={`0,30 ${pts} 100,30`} className="fill" />
      <polyline points={pts} className="line" />
    </svg>
  );
}

export function ago(iso: string) {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export function schedule(a: Agent) {
  if (!a.days.length) return "When you ask";
  const t = new Date(Date.UTC(2000, 0, 2, a.hour, a.minute)).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return a.days.length === 7 ? `Daily · ${t}` : `${a.days.map((d) => DAYS[d]).join(", ")} · ${t}`;
}

export function status(a: Agent, stopped: boolean): { label: string; tone: "on" | "off" | "wait" } {
  if (stopped) return { label: "Stopped", tone: "off" };
  if (a.paused) return { label: a.on_demand ? "Off" : "Paused", tone: "off" };
  if (a.last?.level === "needs_you") return { label: "Waiting for you", tone: "wait" };
  return { label: a.days.length ? "On duty" : "On call", tone: "on" };
}

/** Yesterday vs the 7 days before it, in %. */
export function delta(s: number[]) {
  if (s.length < 9) return null;
  const base = s.slice(-9, -2).reduce((x, y) => x + y, 0) / 7;
  return base ? Math.round(((s[s.length - 2] - base) / base) * 100) : null;
}
