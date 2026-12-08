"use client";
import { useEffect, useState } from "react";
import { BarChart3, Camera as CameraIcon, FileText, FolderOpen, Images, Mic, Trash2, Upload, Video } from "lucide-react";
import ScheduledDrops from "../ScheduledDrops";
import { deleteDraft, listDrafts, type DraftSummary } from "./drafts";
import type { Format } from "./model";

const FORMATS: { id: Format; label: string; icon: React.ReactNode }[] = [
  { id: "video", label: "Video", icon: <Video strokeWidth={2} /> },
  { id: "photo", label: "Photos", icon: <Images strokeWidth={2} /> },
  { id: "text", label: "Text", icon: <FileText strokeWidth={2} /> },
  { id: "voice", label: "Audio", icon: <Mic strokeWidth={2} /> },
  { id: "poll", label: "Poll", icon: <BarChart3 strokeWidth={2} /> },
];

type Props = {
  format: Format;
  onFormat: (f: Format) => void;
  onFiles: (files: File[]) => void;
  onBrowse: () => void;
  onCamera: () => void;
  onStart: () => void;
  onDraft: (id: string) => void;
  onFolder: () => void;
  folderNote: React.ReactNode;
  schedRefresh: number;
};

export default function PickStep({ format, onFormat, onFiles, onBrowse, onCamera, onStart, onDraft, onFolder, folderNote, schedRefresh }: Props) {
  const [drag, setDrag] = useState(false);
  const [drafts, setDrafts] = useState<DraftSummary[] | null>(null);
  useEffect(() => { listDrafts().then(setDrafts).catch(() => setDrafts([])); }, []);
  const media = format === "video" || format === "photo";

  return (
    <div className="st-pick">
      <div className="st-formats" role="tablist" aria-label="What are you posting?">
        {FORMATS.map((f) => (
          <button key={f.id} type="button" role="tab" aria-selected={format === f.id} className={format === f.id ? "on" : ""} onClick={() => onFormat(f.id)}>
            {f.icon}<span>{f.label}</span>
          </button>
        ))}
      </div>

      {media ? (
        <div
          className={`st-drop${drag ? " over" : ""}`}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); onFiles(Array.from(e.dataTransfer.files)); }}
        >
          <span className="st-drop-ic" aria-hidden><Upload strokeWidth={2} /></span>
          <b>{format === "video" ? "Add clips" : "Add photos"}</b>
          <span>{format === "video" ? "Drag them here. Several clips join into one video, up to 3 minutes." : "Drag them here. Up to 9, swiped or played as a slideshow."}</span>
          <div className="st-drop-row">
            <button type="button" className="st-btn primary" onClick={onBrowse}><Upload size={16} strokeWidth={2} /> Choose files</button>
            {format === "video" ? <button type="button" className="st-btn" onClick={onCamera}><CameraIcon size={16} strokeWidth={2} /> Record</button> : null}
          </div>
          {format === "video" ? (
            <div className="st-folder">
              <button type="button" className="st-link" onClick={onFolder}><FolderOpen size={14} strokeWidth={2} /> Post every video in a folder</button>
              {folderNote}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="st-drop plain">
          <b>{format === "text" ? "Words on a card" : format === "voice" ? "An audio file" : "A question with 2 to 4 answers"}</b>
          <button type="button" className="st-btn primary" onClick={onStart}>Start</button>
        </div>
      )}

      {drafts?.length ? (
        <section className="st-drafts">
          <h3>Drafts</h3>
          <ul>
            {drafts.map((d) => (
              <li key={d.id}>
                <button type="button" className="st-draft" onClick={() => onDraft(d.id)}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {d.thumb ? <img src={d.thumb} alt="" /> : <span className="st-draft-ic" aria-hidden>{FORMATS.find((f) => f.id === d.format)?.icon}</span>}
                  <span><b>{d.title || "Untitled"}</b><small>{d.updated_at ? new Date(d.updated_at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : ""}</small></span>
                </button>
                <button type="button" className="st-mini" aria-label={`Delete draft ${d.title}`} onClick={() => deleteDraft(d.id).then(() => setDrafts((l) => (l || []).filter((x) => x.id !== d.id))).catch(() => {})}>
                  <Trash2 size={16} strokeWidth={2} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <ScheduledDrops refresh={schedRefresh} />
    </div>
  );
}
