/** AI captions for official video drops. Web twin: Web/lib/captionAi.ts. */

export const STYLE_LABEL = {
  curiosity: 'Curiosity', emotional: 'Emotional', flirty: 'Flirty', engagement: 'Engagement', commercial: 'Offer',
};

export const TONES = ['playful', 'cheeky', 'flirty', 'romantic', 'mysterious', 'bold', 'humorous', 'provocative', 'emotional', 'luxury', 'casual', 'direct'];

export const words = (v) => String(v || '').replace(/_/g, ' ');

export function captionText(c) {
  return c.cta && !c.text.toLowerCase().includes(c.cta.toLowerCase()) ? `${c.text}\n${c.cta}` : c.text;
}

export function pickFrom(a, c) {
  return {
    analysisId: a.id, style: c.style, emotion: a.primary_emotion, hook_type: c.hook_type, cta_type: c.cta_type,
    objective: c.objective, text: captionText(c),
    offerId: c.style === 'commercial' ? c.offer_id || null : null,
    offerName: c.style === 'commercial' ? a.offer_title : null,
    social: a.social_caption,
  };
}

/** The drop fields for a post written from an AI option (edited = the caption was changed after). */
export function dropFields(pick, finalText) {
  if (!pick) return {};
  return {
    caption_meta: {
      analysis_id: pick.analysisId, style: pick.style, emotion: pick.emotion, hook_type: pick.hook_type,
      cta_type: pick.cta_type, objective: pick.objective, edited: finalText.trim() !== pick.text.trim(),
    },
    ...(pick.offerId ? { offer_id: pick.offerId } : {}),
    ...(pick.social ? { social_caption: pick.social } : {}),
  };
}
