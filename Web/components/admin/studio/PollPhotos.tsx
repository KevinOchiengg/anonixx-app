"use client";
import { useState } from "react";
import { ImagePlus, X } from "lucide-react";
import { uploadFile } from "@/lib/upload";
import type { PollMode } from "./model";
import type { Issue } from "./Studio";

const MODES: { id: PollMode; label: string }[] = [
  { id: "none", label: "Words" },
  { id: "two", label: "Two photos" },
  { id: "one", label: "One split photo" },
];
const SIDES = ["left", "right"];

export default function PollPhotos({ mode, pics, names, issue, onMode, onPics, onName, onError }: {
  mode: PollMode; pics: string[]; names: string[]; issue: Issue | null;
  onMode: (m: PollMode) => void; onPics: (p: string[]) => void; onName: (i: number, v: string) => void; onError: (m: string) => void;
}) {
  const [busy, setBusy] = useState(-1);

  async function pick(slot: number, file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) return onError("Pick a photo.");
    setBusy(slot);
    try {
      const url = await uploadFile(file, "image");
      const next = [...pics];
      next[slot] = url;
      onPics(next);
    } catch (e) { onError((e as Error).message); } finally { setBusy(-1); }
  }

  const slots = mode === "two" ? [0, 1] : mode === "one" ? [0] : [];
  const nameIssue = issue?.field === "name0" || issue?.field === "name1" ? issue : null;
  return (
    <div className="st-field st-field-wide" data-field="pics">
      <div className="st-seg wide" role="group" aria-label="Poll type">
        {MODES.map((m) => (
          <button key={m.id} type="button" className={mode === m.id ? "on" : ""}
            onClick={() => { onMode(m.id); onPics(m.id === "two" ? pics.slice(0, 2) : m.id === "one" ? pics.slice(0, 1) : []); }}>
            {m.label}
          </button>
        ))}
      </div>
      {slots.length ? (
        <>
          <div className={`st-pollpic${mode === "one" ? " one" : ""}`}>
            {slots.map((i) => (
              <div key={i} className={`slot${pics[i] ? " has" : ""}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {pics[i] ? <img src={pics[i]} alt="" /> : null}
                <label className="pick">
                  {pics[i] ? null : (
                    <span className="add"><ImagePlus size={22} strokeWidth={2} aria-hidden />{busy === i ? "Uploading…" : mode === "one" ? "Add the photo" : `Add the ${SIDES[i]} photo`}</span>
                  )}
                  <input type="file" accept="image/*" hidden disabled={busy >= 0} aria-label={`Choose the ${mode === "one" ? "" : `${SIDES[i]} `}photo`}
                    onChange={(e) => { void pick(i, e.target.files?.[0]); e.target.value = ""; }} />
                </label>
                {pics[i] ? (
                  <button type="button" className="clear" aria-label="Remove photo" onClick={() => onPics(pics.map((p, j) => (j === i ? "" : p)))}>
                    <X size={14} strokeWidth={2.4} />
                  </button>
                ) : null}
              </div>
            ))}
            {mode === "one" ? null : <span className="or" aria-hidden>or</span>}
            {[0, 1].map((i) => (
              <input key={i} type="text" maxLength={60} className={`name n${i}`} data-field={`name${i}`} value={names[i] || ""} placeholder="Name this side"
                aria-label={`Name for the ${SIDES[i]} side`} aria-invalid={issue?.field === `name${i}` || undefined}
                onChange={(e) => onName(i, e.target.value)} />
            ))}
          </div>
          {nameIssue || issue?.field === "pics" ? <p className="st-err" role="alert">{(nameIssue || issue)!.msg}</p>
            : <small className="st-hint">{mode === "two" ? "Left photo is A, right is B. Both are cropped to fit." : "One choice on each side. Left is A, right is B."}</small>}
        </>
      ) : null}
    </div>
  );
}
