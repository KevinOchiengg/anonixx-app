import { api } from "@/lib/api";
import { uploadFile } from "@/lib/upload";
import { blankOffer, type Studio } from "./model";

export type DraftSummary = { id: string; title: string; format: string; thumb: string | null; updated_at: string | null };

export const listDrafts = () => api<{ drafts: DraftSummary[] }>("/admin/studio/drafts").then((r) => r.drafts);
export const deleteDraft = (id: string) => api(`/admin/studio/drafts/${id}`, { method: "DELETE" });

// Loads a draft; its files play from their uploaded copies.
export async function openDraft(id: string): Promise<Studio> {
  const d = await api<{ state: Studio }>(`/admin/studio/drafts/${id}`);
  const s = d.state;
  return {
    ...s,
    media: s.media.map((m) => ({ ...m, url: m.remote || m.url, file: undefined })),
    offer: { ...blankOffer(), ...s.offer },
  };
}

// Uploads anything only on this device, then saves. Returns the draft id and the uploaded state.
export async function saveDraft(s: Studio, id: string | null, onBusy: (m: string) => void): Promise<{ id: string; state: Studio }> {
  const media = [...s.media];
  const used = new Set([...(s.clip ? [s.clip.media] : []), ...s.photos]);
  for (let i = 0; i < media.length; i++) {
    const m = media[i];
    if (m.remote || !m.file || !used.has(m.id)) continue;
    onBusy(`Saving media ${i + 1} of ${media.length}…`);
    media[i] = { ...m, remote: await uploadFile(m.file, m.kind === "video" ? "video" : "image", (p) => onBusy(`Saving media ${i + 1} of ${media.length}… ${p}%`)) };
  }
  const state: Studio = { ...s, media: media.filter((m) => used.has(m.id)) };
  const stored = { ...state, media: state.media.map(({ file: _f, ...m }) => ({ ...m, url: m.remote || "" })) };
  const first = state.media.find((m) => m.kind === "image" && m.remote);
  const body = {
    title: (s.text || s.question || s.layers.find((l) => l.kind !== "caption")?.text || "Untitled").slice(0, 120),
    format: s.format,
    thumb: first?.remote || null,
    state: stored,
  };
  onBusy("Saving draft…");
  const r = id
    ? await api<{ id: string }>(`/admin/studio/drafts/${id}`, { method: "PUT", body })
    : await api<{ id: string }>("/admin/studio/drafts", { body });
  return { id: r.id, state };
}
