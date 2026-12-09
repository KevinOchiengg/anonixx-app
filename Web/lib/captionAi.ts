import { api } from "./api";

export type CaptionOption = {
  style: "curiosity" | "emotional" | "flirty" | "engagement" | "commercial";
  objective: string;
  hook_type: string;
  text: string;
  cta: string;
  cta_type: string;
  repeat_score?: number;
  offer_id?: string;
  disclosure?: string;
};

export type CaptionAnalysis = {
  id: string;
  status: "ready" | "empty" | "explicit" | "needs_review";
  scene: { summary: string; people_count: number; setting: string; activities: string[] } | null;
  uncertain: string[];
  adult_status: string;
  primary_emotion: string;
  secondary_emotions: string[];
  captions: CaptionOption[];
  offer_id: string | null;
  offer_title: string | null;
  social_caption: string | null;
  bank_caption?: string | null;
};

// What the drop stores about the option used (POST /drops: caption_meta, offer_id, social_caption).
export type AiPick = {
  analysisId: string;
  style: string;
  emotion: string;
  hook_type: string;
  cta_type: string;
  objective: string;
  text: string;
  offerId: string | null;
  offerName: string | null;
  social: string | null;
};

export const STYLE_LABEL: Record<string, string> = {
  curiosity: "Curiosity", emotional: "Emotional", flirty: "Flirty", engagement: "Engagement", commercial: "Offer",
};

export const TONES = ["playful", "cheeky", "flirty", "romantic", "mysterious", "bold", "humorous", "provocative", "emotional", "luxury", "casual", "direct"];

export const words = (s: string) => s.replace(/_/g, " ");

export const analyseVideo = (body: { media_url?: string; images?: string[]; start: number; end: number; tones?: string[]; regenerate?: boolean }) =>
  api<CaptionAnalysis>("/caption-ai/analyse", { body });

export function captionText(c: CaptionOption) {
  return c.cta && !c.text.toLowerCase().includes(c.cta.toLowerCase()) ? `${c.text}\n${c.cta}` : c.text;
}

export function pickFrom(a: CaptionAnalysis, c: CaptionOption): AiPick {
  return {
    analysisId: a.id, style: c.style, emotion: a.primary_emotion, hook_type: c.hook_type, cta_type: c.cta_type,
    objective: c.objective, text: captionText(c),
    offerId: c.style === "commercial" ? c.offer_id || null : null,
    offerName: c.style === "commercial" ? a.offer_title : null,
    social: a.social_caption,
  };
}

/** The drop fields for a post written from an AI option (edited = the caption was changed after). */
export function dropFields(pick: AiPick | null, finalText: string) {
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
