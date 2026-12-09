/** AI captions on official photo and video drops (admin). Web twin: Web/lib/captionAi.ts. */
export const words = (v) => String(v || '').replace(/_/g, ' ');

export const STATUS_LABEL = {
  captioned: 'Captioned', explicit: 'Explicit: kept its caption', needs_review: 'Check: may show someone under 18',
  failed: "Couldn't read it", restored: 'Restored',
};
