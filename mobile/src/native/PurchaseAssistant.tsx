import { useReviewedPurchaseSave } from "../../../shared/project-work/useReviewedPurchaseSave";
import { useEffect, useRef, useState } from "react";
import { Platform, View } from "react-native";
import {
  useAudioRecorder,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
} from "expo-audio";
import { File } from "expo-file-system";
import { AppText, Button } from "@/components";
import { Field, Panel, SegmentedControl, kit, useCopy } from "@/components/MobileKit";
import { usePurchaseAssistant } from "../../../shared/project-work/usePurchaseAssistant";
import type { FinanceClient } from "../../../shared/project-work/useProjectFinance";
import type { PurchaseDraft } from "../../../shared/contracts/purchase-assistant";
export function PurchaseAssistant({
  finance,
  onApply,
}: {
  finance: FinanceClient;
  onApply: (draft: PurchaseDraft) => void;
}) {
  const reviewedSave = useReviewedPurchaseSave(finance);
  const ai = usePurchaseAssistant(finance),
    copy = useCopy(),
    recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [recording, setRecording] = useState(false),
    [language, setLanguage] = useState<"ar" | "en">("ar"),
    [processing, setProcessing] = useState(false),
    [preparing, setPreparing] = useState(false),
    [error, setError] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null),
    stopping = useRef(false),
    starting = useRef(false),
    alive = useRef(true),
    stopRef = useRef<() => void>(() => {});
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
      void setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    };
  }, []);
  async function stop() {
    if (stopping.current) return;
    stopping.current = true;
    setProcessing(true);
    try {
      if (timer.current) clearTimeout(timer.current);
      if (recorder.getStatus().isRecording) await recorder.stop();
      setRecording(false);
      await setAudioModeAsync({ allowsRecording: false });
      const uri = recorder.uri;
      if (!uri) throw Error();
      let content: string;
      let format = "m4a";
      if (Platform.OS === "web") {
        const blob = await (await fetch(uri)).blob();
        if (!blob.size || blob.size > 4194304) throw Error();
        format = blob.type.includes("mp4") ? "mp4" : blob.type.includes("ogg") ? "ogg" : "webm";
        content = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(Error());
          reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
          reader.readAsDataURL(blob);
        });
        URL.revokeObjectURL(uri);
      } else {
        const file = new File(uri);
        if (file.size > 4194304) throw Error();
        content = await file.base64();
        file.delete();
      }
      if (alive.current)
        await ai.transcribe(content, format, language);
    } catch {
      if (alive.current)
        setError(
          copy("Could not process recording. Type instead.", "تعذّر قراءة التسجيل، اكتبي بدلًا منه."),
        );
    } finally {
      stopping.current = false;
      if (alive.current) {
        setRecording(false);
        setProcessing(false);
      }
    }
  }
  useEffect(() => {
    stopRef.current = () => void stop();
  });
  async function start() {
    if (starting.current) return;
    starting.current = true;
    setPreparing(true);
    setError("");
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted || !alive.current) throw Error();
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      if (!alive.current) {
        await setAudioModeAsync({ allowsRecording: false });
        return;
      }
      recorder.record({ forDuration: 60 });
      setRecording(true);
      timer.current = setTimeout(() => stopRef.current(), 60000);
    } catch {
      setError(
        copy(
          "Microphone permission is required. You can type instead.",
          "الميكروفون غير متاح؛ بإمكانك الكتابة.",
        ),
      );
    } finally {
      starting.current = false;
      if (alive.current) setPreparing(false);
    }
  }
  async function saveDraft() {
    if (!ai.draft) return;
    setError("");
    try {
      const saved = await reviewedSave.save(ai.draft);
      if (saved) ai.clearDraft();
      else
        setError(
          "Could not save. The review is preserved; retry after checking the connection. / تعذّر الحفظ؛ الملخص محفوظ للمحاولة مجددًا.",
        );
    } catch {
      setError(
        "Could not save. Reload and retry; your review has not been cleared. / تعذّر الحفظ؛ أعيدي التحميل والمحاولة.",
      );
    }
  }

  return (
    <Panel title={copy("Purchase assistant", "مساعد تسجيل الشراء")}>
      <AppText>
        {copy(
          "Choose Arabic or English, then review the text and draft. For mixed speech choose Arabic. Audio and purchase text are sent to Groq for analysis.",
          "اختاري عربي أو إنجليزي. للكلام المخلوط اختاري عربي، وبعدين راجعي النص والملخص. يُرسل الصوت ونص الشراء إلى Groq للتحليل.",
        )}
      </AppText>
      <SegmentedControl
        accessibilityLabel="Recording language"
        value={language}
        disabled={recording || processing || preparing || ai.busy}
        options={[
          { id: "ar", label: "العربية" },
          { id: "en", label: "English" },
        ]}
        onChange={(v) => {
          setLanguage(v as "ar" | "en");
          ai.setText(ai.text);
        }}
      />
      <Button
        title={
          recording
            ? copy("Stop recording", "إيقاف التسجيل")
            : copy("Record purchase", "تسجيل شراء بالصوت")
        }
        variant="ghost"
        disabled={preparing || ai.busy || processing || finance.saving || !!finance.data?.readOnly}
        onPress={() => (recording ? void stop() : void start())}
      />
      <Field
        label={copy("Purchase speech text", "نص الشراء")}
        value={ai.text}
        onChangeText={ai.setText}
        multiline
        maxLength={2000}
        editable={!ai.busy && !recording && !processing}
      />
      {!!(error || ai.error) && <AppText accessibilityRole="alert">{error || ai.error}</AppText>}
      <Button
        title={
          ai.busy ? copy("Analysing…", "جارٍ التحليل…") : copy("Analyse purchase", "تحليل الشراء")
        }
        disabled={
          recording ||
          processing ||
          ai.busy ||
          finance.saving ||
          !ai.text.trim() ||
          !!finance.data?.readOnly
        }
        onPress={() => void ai.analyse()}
      />
      {reviewedSave.saved && (
        <AppText accessibilityRole="alert">{copy("Purchase recorded.", "تم حفظ الشراء.")}</AppText>
      )}
      {ai.draft && (
        <View style={kit.stack}>
          <AppText weight="semibold">{copy("Review purchase", "راجعي الشراء")}</AppText>
          {(ai.draft.lines?.length ? ai.draft.lines : [ai.draft]).map((line, index) => (
            <AppText key={index}>
              {line.label} · {copy("Quantity", "الكمية")}: {line.quantity ?? "—"} ·{" "}
              {copy("Unit price", "سعر الوحدة")}: {line.unitPrice ?? "—"}{" "}
              {line.currency ?? finance.data?.budget?.currency}
            </AppText>
          ))}

          <AppText>
            {ai.draft.bomItemId
              ? copy("Matched to a project part.", "تمت مطابقة قطعة بالمشروع.")
              : copy(
                  "No exact BOM match. Select the purchased part below if needed.",
                  "لا توجد مطابقة دقيقة؛ اختاري القطعة من النموذج بالأسفل عند الحاجة.",
                )}
          </AppText>
          <AppText>
            {copy("Total", "المجموع")}: {ai.draft.total ?? "—"}{" "}
            {ai.draft.currency ?? finance.data?.budget?.currency}
          </AppText>
          <AppText>
            {ai.draft.sellerName} · {ai.draft.purchasedOn}
          </AppText>
          {ai.draft.questions.map((q, index) => (
            <AppText key={index} accessibilityRole="alert">
              {q}
            </AppText>
          ))}
          <Button
            title={
              finance.saving ? copy("Saving…", "جارٍ الحفظ…") : copy("Save purchase", "حفظ الشراء")
            }
            disabled={
              !ai.draft.canApply ||
              finance.saving ||
              (ai.draft.lines?.length ? ai.draft.lines : [ai.draft]).some(
                (l) => l.quantity === null || l.unitPrice === null,
              )
            }
            onPress={() => void saveDraft()}
          />
          {(ai.draft.lines?.length ?? 1) === 1 && (
            <Button
              title={copy("Edit details manually", "تعديل التفاصيل يدويًا")}
              variant="ghost"
              disabled={finance.saving}
              onPress={() => onApply(ai.draft!)}
            />
          )}
          <AppText>
            {copy(
              "Review all items and the total, then Save purchase.",
              "راجعي القطع والمجموع ثم اضغطي حفظ الشراء.",
            )}
          </AppText>
        </View>
      )}
    </Panel>
  );
}
