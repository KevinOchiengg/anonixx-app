import { Platform } from 'react-native';
import { uploadToR2 } from '../../../utils/upload';
import { uploadToStream } from '../../../utils/streamVideo';
import { authed, blankOffer } from './model';

export const listDrafts = () => authed('/admin/studio/drafts').then((r) => r.drafts || []);
export const deleteDraft = (id) => authed(`/admin/studio/drafts/${id}`, { method: 'DELETE' });

const VIDEO_TYPE = Platform.OS === 'ios' ? 'video/quicktime' : 'video/mp4';

export async function uploadMedia(m) {
  if (m.remote) return m.remote;
  return uploadToR2(m.url, m.kind === 'video' ? 'video' : 'image', m.kind === 'video' ? VIDEO_TYPE : 'image/jpeg');
}

/** Starts shrinking and uploading a picked video right away; Post waits on it. Web twin: Web/lib/bgUpload.ts. */
export function startVideoUpload(m, toStream) {
  const job = toStream
    ? uploadToStream(m.url).then((uid) => ({ streamUid: uid }))
    : uploadMedia(m).then((url) => ({ url }));
  job.catch(() => {});
  return job;
}

// Loads a draft; its files play from their uploaded copies.
export async function openDraft(id) {
  const { state } = await authed(`/admin/studio/drafts/${id}`);
  return {
    ...state,
    media: (state.media || []).map((m) => ({ ...m, url: m.remote || m.url })),
    offer: { ...blankOffer(), ...state.offer },
  };
}

// Uploads anything only on this phone, then saves. Returns the draft id and the uploaded state.
export async function saveDraft(s, id, onBusy) {
  const used = new Set([...(s.clip ? [s.clip.media] : []), ...s.photos]);
  const media = [];
  let n = 0;
  for (const m of s.media) {
    if (!used.has(m.id)) continue;
    n += 1;
    if (!m.remote) onBusy(`Saving media ${n}…`);
    media.push({ ...m, remote: await uploadMedia(m) });
  }
  const state = { ...s, media };
  const stored = { ...state, media: media.map((m) => ({ ...m, url: m.remote })) };
  const thumb = media.find((m) => m.kind === 'image')?.remote || null;
  const body = {
    title: (s.text || s.question || s.layers.find((l) => l.kind !== 'caption')?.text || 'Untitled').slice(0, 120),
    format: s.format, thumb, state: stored,
  };
  onBusy('Saving draft…');
  const r = id
    ? await authed(`/admin/studio/drafts/${id}`, { method: 'PUT', body })
    : await authed('/admin/studio/drafts', { body });
  return { id: r.id, state };
}
