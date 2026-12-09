// AI captions on official photo and video drops (admin). Backend: /caption-ai.
export const words = (s: string) => s.replace(/_/g, " ");

export const STATUS_LABEL: Record<string, string> = {
  captioned: "Captioned", explicit: "Explicit: kept its caption", needs_review: "Check: may show someone under 18",
  failed: "Couldn't read it", restored: "Restored",
};
