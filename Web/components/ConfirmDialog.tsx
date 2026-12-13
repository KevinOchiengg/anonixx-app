"use client";
import { useEffect, useRef, useState } from "react";
import {
  Ban, BellOff, BellRing, CircleCheck, Coins, DoorOpen, Flag, Info, LogOut, Radio, Rocket, Trash2, TriangleAlert, type LucideIcon,
} from "lucide-react";
import "@/app/confirm.css";

export type AlertIcon =
  | "delete" | "block" | "report" | "coins" | "boost" | "live" | "leave" | "logout" | "mute" | "warning" | "info" | "sent" | "bell";

export type PromptField = {
  name: string;
  label: string;
  placeholder?: string;
  type?: "text" | "number";
  initial?: string;
  maxLength?: number;
};

export type ConfirmOptions = {
  title: string;
  message?: React.ReactNode;
  detail?: React.ReactNode;
  confirmLabel?: string;
  /** null hides the cancel button (a notice). */
  cancelLabel?: string | null;
  tone?: "default" | "danger" | "success";
  icon?: AlertIcon;
  /** Text fields: the alert becomes a prompt and resolves with what was typed. */
  fields?: PromptField[];
  /** Returns a short problem to show under the fields, or null when the values are fine. */
  validate?: (values: Record<string, string>) => string | null;
};

const ICONS: Record<AlertIcon, LucideIcon> = {
  delete: Trash2,
  block: Ban,
  report: Flag,
  coins: Coins,
  boost: Rocket,
  live: Radio,
  leave: DoorOpen,
  logout: LogOut,
  mute: BellOff,
  warning: TriangleAlert,
  info: Info,
  sent: CircleCheck,
  bell: BellRing,
};

type Props = ConfirmOptions & { onConfirm: (values: Record<string, string>) => void; onCancel: () => void };

export default function ConfirmDialog({
  title, message, detail, confirmLabel = "Confirm", cancelLabel = "Cancel", tone = "default", icon, fields, validate,
  onConfirm, onCancel,
}: Props) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  const firstField = useRef<HTMLInputElement>(null);
  const danger = tone === "danger";
  const Icon = ICONS[icon || (danger ? "warning" : "info")];
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries((fields || []).map((f) => [f.name, f.initial ?? ""])));
  const [problem, setProblem] = useState("");

  const submit = () => {
    const trimmed = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim()]));
    const issue = validate?.(trimmed) ?? null;
    if (issue) { setProblem(issue); return; }
    onConfirm(trimmed);
  };

  useEffect(() => {
    (firstField.current || confirmRef.current)?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  return (
    <div className="cf-back" onClick={onCancel}>
      <div
        className={`cf-card${danger ? " danger" : tone === "success" ? " success" : ""}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="cf-title"
        aria-describedby={message ? "cf-msg" : undefined}
        onClick={(e) => e.stopPropagation()}
      >
        <span className="cf-grip" aria-hidden />
        <span className="cf-orb" aria-hidden><Icon strokeWidth={2} /></span>
        <h3 id="cf-title">{title}</h3>
        {message ? <p id="cf-msg" className="cf-msg">{message}</p> : null}
        {detail ? <div className="cf-detail">{detail}</div> : null}
        {fields?.length ? (
          <form className="cf-fields" onSubmit={(e) => { e.preventDefault(); submit(); }}>
            {fields.map((f, i) => (
              <label key={f.name}>
                <span>{f.label}</span>
                <input
                  ref={i === 0 ? firstField : undefined}
                  type="text"
                  inputMode={f.type === "number" ? "numeric" : undefined}
                  value={values[f.name] ?? ""}
                  placeholder={f.placeholder}
                  maxLength={f.maxLength}
                  onChange={(e) => { setProblem(""); setValues((v) => ({ ...v, [f.name]: e.target.value })); }}
                />
              </label>
            ))}
            {problem ? <p className="cf-problem" role="alert">{problem}</p> : null}
            <button type="submit" hidden aria-hidden tabIndex={-1} />
          </form>
        ) : null}
        <div className="cf-actions">
          <button
            type="button"
            ref={confirmRef}
            className={`cf-btn primary${danger ? " danger" : ""}`}
            onClick={submit}
          >
            {confirmLabel}
          </button>
          {cancelLabel !== null ? (
            <button type="button" className="cf-btn ghost" onClick={onCancel}>{cancelLabel}</button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
