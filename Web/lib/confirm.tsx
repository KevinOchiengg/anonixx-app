"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import ConfirmDialog, { type ConfirmOptions } from "@/components/ConfirmDialog";

export type { ConfirmOptions, AlertIcon, PromptField } from "@/components/ConfirmDialog";

type Answer = { ok: boolean; values: Record<string, string> };
type Ask = (options: ConfirmOptions) => Promise<Answer>;
type Confirm = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<Confirm | null>(null);
const NO: Answer = { ok: false, values: {} };

let host: Ask | null = null;

/** Shows the Anonixx alert from anywhere; resolves true when the main action is chosen. */
export function askConfirm(options: ConfirmOptions): Promise<boolean> {
  return host ? host(options).then((a) => a.ok) : Promise.resolve(false);
}

/** The Anonixx alert with text fields; resolves with the trimmed values, or null when cancelled. */
export async function askPrompt(options: ConfirmOptions & { fields: NonNullable<ConfirmOptions["fields"]> }): Promise<Record<string, string> | null> {
  const a = host ? await host(options) : NO;
  return a.ok ? a.values : null;
}

/** A notice with a single button. */
export function showAlert(options: Omit<ConfirmOptions, "cancelLabel">): Promise<boolean> {
  return askConfirm({ confirmLabel: "Got it", ...options, cancelLabel: null });
}

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((a: Answer) => void) | null>(null);

  const ask = useCallback<Ask>((next) => {
    resolver.current?.(NO);
    setOptions(next);
    return new Promise<Answer>((resolve) => { resolver.current = resolve; });
  }, []);
  const confirm = useCallback<Confirm>((next) => ask(next).then((a) => a.ok), [ask]);

  useEffect(() => {
    host = ask;
    return () => { if (host === ask) host = null; };
  }, [ask]);

  const settle = useCallback((a: Answer) => {
    resolver.current?.(a);
    resolver.current = null;
    setOptions(null);
  }, []);

  const cancel = useCallback(() => settle(NO), [settle]);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {options ? <ConfirmDialog {...options} onConfirm={(values) => settle({ ok: true, values })} onCancel={cancel} /> : null}
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): Confirm {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error("useConfirm must be used inside ConfirmProvider");
  return confirm;
}
