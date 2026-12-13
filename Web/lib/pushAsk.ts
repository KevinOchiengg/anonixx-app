import { askConfirm } from "./confirm";
import { enablePush, pushEnabled, pushSupported } from "./push";

const KEY = "anonixx.pushAsk";
const GAP = 7 * 24 * 60 * 60 * 1000;

/** True when notifications are off here, the browser can still ask, and we haven't asked this week. */
export async function canAskPush(): Promise<boolean> {
  if (!pushSupported() || Notification.permission === "denied") return false;
  try {
    if (Date.now() - Number(localStorage.getItem(KEY) || 0) < GAP) return false;
  } catch { /* storage blocked: still ask */ }
  return !(await pushEnabled().catch(() => true));
}

export function markPushAsked() {
  try { localStorage.setItem(KEY, String(Date.now())); } catch { /* storage blocked */ }
}

export async function turnOnPush(onError?: (m: string) => void) {
  try { await enablePush(); } catch (e) { onError?.((e as Error).message); }
}

/** After a first message: one card asking to turn notifications on. */
export async function offerPush(onError?: (m: string) => void) {
  if (!(await canAskPush())) return;
  markPushAsked();
  const ok = await askConfirm({
    title: "Know when they reply.",
    message: "We'll ping you, even with Anonixx closed.",
    icon: "bell",
    tone: "success",
    confirmLabel: "Turn on",
    cancelLabel: "Not now",
  });
  if (ok) await turnOnPush(onError);
}
