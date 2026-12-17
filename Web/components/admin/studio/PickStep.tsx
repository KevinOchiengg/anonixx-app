"use client";
import { useEffect, useRef, useState } from "react";
import { BarChart3, FileText, FolderOpen, Images, Mic, Trash2, Video } from "lucide-react";
import ScheduledDrops from "../ScheduledDrops";
import { deleteDraft, listDrafts, type DraftSummary } from "./drafts";
import type { Format } from "./model";

const ICONS: Record<Format, React.ReactNode> = {
  video: <Video strokeWidth={2} />,
  photo: <Images strokeWidth={2} />,
  text: <FileText strokeWidth={2} />,
  voice: <Mic strokeWidth={2} />,
  poll: <BarChart3 strokeWidth={2} />,
};
const TILES: { id: Format; label: string }[] = [
  { id: "photo", label: "Photos" },
  { id: "text", label: "Text" },
  { id: "voice", label: "Audio" },
  { id: "poll", label: "Poll" },
];
const UNDO_MS = 5000;

type Props = {
  onPick: (f: Format) => void;
  onFiles: (files: File[]) => void;
  onDraft: (id: string) => void;
  onFolder: () => void;
  folderNote: React.ReactNode;
  schedRefresh: number;
};

export default function PickStep({ onPick, onFiles, onDraft, onFolder, folderNote, schedRefresh }: Props) {
  const [drag, setDrag] = useState(false);
  const [tab, setTab] = useState<"drafts" | "soon">("drafts");
  const [drafts, setDrafts] = useState<DraftSummary[] | null>(null);
  const [removed, setRemoved] = useState<DraftSummary | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const pending = useRef<string | null>(null);

  useEffect(() => {
    listDrafts().then(setDrafts).catch(() => setDrafts([]));
    if (new URLSearchParams(window.location.search).get("tab") === "soon") setTab("soon");
  }, []);
  useEffect(() => () => {
    window.clearTimeout(timer.current);
    if (pending.current) deleteDraft(pending.current).catch(() => {});
  }, []);

  function commit() {
    window.clearTimeout(timer.current);
    if (pending.current) deleteDraft(pending.current).catch(() => {});
    pending.current = null;
    setRemoved(null);
  }

  function remove(d: DraftSummary) {
    commit();
    pending.current = d.id;
    setRemoved(d);
    setDrafts((l) => (l || []).filter((x) => x.id !== d.id));
    timer.current = window.setTimeout(commit, UNDO_MS);
  }

  function undo() {
    window.clearTimeout(timer.current);
    const d = removed;
    pending.current = null;
    setRemoved(null);
    if (d) setDrafts((l) => [d, ...(l || [])]);
  }

  return (
    <div
      className={`st-pick${drag ? " over" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); onFiles(Array.from(e.dataTransfer.files)); }}
    >
      <button type="button" className="st-hero" onClick={() => onPick("video")}>
        <span className="ic" aria-hidden>{ICONS.video}</span>
        <span><b>Video</b><small>Choose one or drop it here. Up to 3 minutes.</small></span>
      </button>

      <div className="st-tiles">
        {TILES.map((t) => (
          <button key={t.id} type="button" onClick={() => onPick(t.id)}>
            {ICONS[t.id]}<span>{t.label}</span>
          </button>
        ))}
      </div>

      <div className="st-folder">
        <button type="button" className="st-link" onClick={onFolder}><FolderOpen size={14} strokeWidth={2} /> Post a whole folder of videos</button>
        {folderNote}
      </div>

      <div className="st-seg wide" role="tablist" aria-label="Your posts">
        <button type="button" role="tab" aria-selected={tab === "drafts"} className={tab === "drafts" ? "on" : ""} onClick={() => setTab("drafts")}>
          Drafts{drafts?.length ? ` · ${drafts.length}` : ""}
        </button>
        <button type="button" role="tab" aria-selected={tab === "soon"} className={tab === "soon" ? "on" : ""} onClick={() => setTab("soon")}>Coming up</button>
      </div>

      {tab === "drafts" ? (
        drafts?.length ? (
          <ul className="st-drafts">
            {drafts.map((d) => (
              <li key={d.id}>
                <button type="button" className="st-draft" onClick={() => onDraft(d.id)}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {d.thumb ? <img src={d.thumb} alt="" /> : <span className="st-draft-ic" aria-hidden>{ICONS[d.format as Format]}</span>}
                  <span><b>{d.title || "Untitled"}</b><small>{d.updated_at ? new Date(d.updated_at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : ""}</small></span>
                </button>
                <button type="button" className="st-mini" aria-label={`Delete draft ${d.title || "Untitled"}`} onClick={() => remove(d)}>
                  <Trash2 size={16} strokeWidth={2} />
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="st-hint">{drafts ? "No drafts. Save draft keeps one here." : "Loading…"}</p>
      ) : <ScheduledDrops refresh={schedRefresh} empty="Nothing scheduled." bare />}

      {removed ? (
        <div className="st-toast" role="status">
          <span>Draft deleted</span>
          <button type="button" onClick={undo}>Undo</button>
        </div>
      ) : null}
    </div>
  );
}
