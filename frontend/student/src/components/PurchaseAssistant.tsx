import { useEffect, useRef, useState } from "react";
import { Button } from "./ui/button";
import { usePurchaseAssistant } from "../../../../shared/project-work/usePurchaseAssistant";
import type { FinanceClient } from "../../../../shared/project-work/useProjectFinance";
import type { PurchaseDraft } from "../../../../shared/contracts/purchase-assistant";
export function PurchaseAssistant({
  finance,
  onApply,
}: {
  finance: FinanceClient;
  onApply: (draft: PurchaseDraft) => void;
}) {
  const ai = usePurchaseAssistant(finance);
  const [recording, setRecording] = useState(false),
    [preparing, setPreparing] = useState(false),
    [micError, setMicError] = useState("");
  const recorder = useRef<MediaRecorder | null>(null),
    stream = useRef<MediaStream | null>(null),
    timer = useRef<ReturnType<typeof setTimeout> | null>(null),
    alive = useRef(true),
    starting = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
      if (recorder.current?.state === "recording") recorder.current.stop();
      stream.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);
  async function start() {
    if (starting.current) return;
    starting.current = true;
    setPreparing(true);
    setMicError("");
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw Error();
      const source = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive.current) {
        source.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = source;
      const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((t) =>
        MediaRecorder.isTypeSupported(t),
      );
      const rec = new MediaRecorder(source, mime ? { mimeType: mime } : undefined);
      recorder.current = rec;
      const chunks: BlobPart[] = [];
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      rec.onstop = () => {
        source.getTracks().forEach((t) => t.stop());
        if (timer.current) clearTimeout(timer.current);
        if (!alive.current) return;
        setRecording(false);
        const blob = new Blob(chunks, { type: rec.mimeType });
        if (!blob.size || blob.size > 4194304) {
          setMicError("Record up to 60 seconds (max 4 MiB).");
          return;
        }
        const reader = new FileReader();
        reader.onerror = () => setMicError("Could not read recording.");
        reader.onload = () => {
          if (alive.current)
            void ai.transcribe(
              String(reader.result).split(",")[1] ?? "",
              rec.mimeType.includes("mp4") ? "mp4" : "webm",
            );
        };
        reader.readAsDataURL(blob);
      };
      rec.onerror = () => {
        source.getTracks().forEach((t) => t.stop());
        setRecording(false);
        setMicError("Recording failed. You can type instead.");
      };
      rec.start();
      setRecording(true);
      timer.current = setTimeout(() => {
        if (rec.state === "recording") rec.stop();
      }, 60000);
    } catch {
      stream.current?.getTracks().forEach((t) => t.stop());
      setMicError("Microphone unavailable or permission denied. You can type instead.");
    } finally {
      starting.current = false;
      if (alive.current) setPreparing(false);
    }
  }
  return (
    <section className="insight-paper grid gap-3">
      <h2>Purchase assistant · مساعد الشراء</h2>
      <p>
        Say what you bought, the quantity and price. Review the text and draft before saving. Audio
        and purchase text are sent to Groq for analysis.
      </p>
      <Button
        variant="outline"
        disabled={preparing || ai.busy || finance.saving || !!finance.data?.readOnly}
        onClick={() => (recording ? recorder.current?.stop() : void start())}
      >
        {recording ? "Stop recording" : "Record purchase"}
      </Button>
      <label className="grid gap-2">
        What did you buy?
        <textarea
          aria-label="Purchase speech text"
          className="min-h-24 rounded-xl border border-border p-3"
          maxLength={2000}
          value={ai.text}
          disabled={ai.busy || recording}
          placeholder="اشتريت مقاومتين، سعر الواحدة 2 شيكل"
          onChange={(e) => ai.setText(e.target.value)}
        />
      </label>
      {(micError || ai.error) && <p role="alert">{micError || ai.error}</p>}
      <Button
        disabled={
          recording || ai.busy || finance.saving || !ai.text.trim() || !!finance.data?.readOnly
        }
        onClick={() => void ai.analyse()}
      >
        {ai.busy ? "Analysing…" : "Analyse purchase"}
      </Button>
      {ai.draft && (
        <div className="grid gap-2 rounded-xl border border-border p-4">
          <strong>Review purchase · راجع الشراء</strong>
          <p>
            {ai.draft.label || "Item not clear"} · Quantity: {ai.draft.quantity ?? "—"} · Unit
            price: {ai.draft.unitPrice ?? "—"} {ai.draft.currency ?? finance.data?.budget?.currency}
          </p>
          <p>
            {ai.draft.bomItemId
              ? "Matched to a project part."
              : "No exact BOM match. Choose the purchased part in the form below if needed."}
          </p>
          <p>
            Total: {ai.draft.total ?? "—"} {ai.draft.currency ?? finance.data?.budget?.currency}
          </p>
          <p>
            {ai.draft.sellerName} · {ai.draft.purchasedOn}
          </p>
          {ai.draft.questions.map((q) => (
            <p key={q} role="alert">
              {q}
            </p>
          ))}
          <Button
            disabled={!ai.draft.canApply || finance.saving}
            onClick={() => onApply(ai.draft!)}
          >
            Use in purchase form
          </Button>
          <p>Nothing is saved yet. Check the form below, then press Save purchase.</p>
        </div>
      )}
    </section>
  );
}
