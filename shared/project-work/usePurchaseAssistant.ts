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
      if (epoch.current !== version) return;
      setError(
        path === "transcribe" && e instanceof ApiError && e.status === 400
          ? "Could not understand the recording. Check Arabic/English selection, record again or type. / لم نفهم التسجيل؛ تأكدي من اختيار اللغة أو اكتبي النص."
          : e instanceof ApiError && e.status === 429
            ? "AI rate/quota limit reached. Wait briefly, then retry or enter manually. / وصلنا حد الطلبات؛ انتظري قليلًا ثم أعيدي المحاولة."
            : e instanceof ApiError && (e.status === 503 || e.status === 502)
              ? "AI temporarily unavailable. Retry later or enter manually. / خدمة الذكاء الاصطناعي غير متاحة مؤقتًا."
              : e instanceof ApiError && e.status === 0
                ? "Connection unavailable. Check the connection and retry. / تعذّر الاتصال؛ تأكدي من الاتصال ثم أعيدي المحاولة."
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
    clearDraft: () => setDraft(null),
    analyse: () =>
      run<PurchaseDraft>("preview", { text }, (value) => {
        if (
          !value.label ||
          (value.quantity === null &&
            value.unitPrice === null &&
            !value.lines?.some((line) => line.quantity !== null || line.unitPrice !== null))
        ) {
          setDraft(null);
          setError(
            "Purchase is unclear. Edit the transcript or record again, including the item, quantity and price. / الشراء مش واضح؛ عدّلي النص أو أعيدي التسجيل مع اسم القطعة والكمية والسعر.",
          );
          return;
        }
        setDraft(value);
      }),
    transcribe: (content: string, format: string, language: "ar" | "en" = "ar") =>
      run<{ transcript: string }>("transcribe", { content, format, language }, (value) =>
        setText(value.transcript),
      ),
  };
}
