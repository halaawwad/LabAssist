import { useRef, useState } from "react";
import type { FinanceClient } from "./useProjectFinance";
import type { PurchaseDraft } from "../contracts/purchase-assistant";
import { ApiError } from "../auth/session-client";
export function usePurchaseAssistant(finance: FinanceClient) {
  const [text, setTextValue] = useState(""),
    [draft, setDraft] = useState<PurchaseDraft | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const active = useRef(false),
    epoch = useRef(0);
  const setText = (value: string) => {
    epoch.current++;
    setTextValue(value);
    setDraft(null);
    setError("");
  };
  async function run<T>(path: string, body: unknown, accept: (value: T) => void) {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setError("");
    setDraft(null);
    const version = epoch.current;
    try {
      const value = await finance.assistantRequest<T>(path, body);
      if (epoch.current === version) accept(value);
    } catch (e) {
      setError(
        e instanceof ApiError && (e.status === 429 || e.status === 503)
          ? "AI unavailable or free quota reached. Retry later or enter manually. / الخدمة غير متاحة أو انتهت الحصة المجانية."
          : "Could not analyse the purchase. Edit the text or enter manually. / تعذّر التحليل؛ عدّل النص أو أدخل يدويًا.",
      );
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  return {
    text,
    setText,
    draft,
    busy,
    error,
    analyse: () => run<PurchaseDraft>("preview", { text }, setDraft),
    transcribe: (content: string, format: string) =>
      run<{ transcript: string }>("transcribe", { content, format }, (value) =>
        setText(value.transcript),
      ),
  };
}
