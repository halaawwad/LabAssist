import { useState } from "react";
import { View } from "react-native";
import { Panel } from "@/components/MobileKit";
import { AppText, Button } from "@/components";
import type { ReportDraftConflict } from "../../../../shared/reports/useReportWorkspace";
import { conflictText, type DraftChoice } from "../../../../shared/reports/draft-merge";
export function ReportConflictNative({
  conflict,
  onResolve,
}: {
  conflict: ReportDraftConflict<unknown>;
  onResolve: (choices: Record<string, DraftChoice>) => Promise<boolean>;
}) {
  const [choices, setChoices] = useState<Record<string, DraftChoice>>({});
  const [busy, setBusy] = useState(false);
  return (
    <Panel tint="#fff8e9" title="Review teammate changes · مراجعة تعديل زميلتك">
      <AppText>
        تعديلاتك باقية. تُدمج الأجزاء المختلفة؛ اختاري النسخة المناسبة للأجزاء التي عدّلتماها معًا. لن
        يتم التسليم تلقائيًا.
      </AppText>
      {conflict.merge.conflicts.map((field, index) => (
        <View
          key={field.id}
          style={{ gap: 12, borderTopWidth: 1, borderColor: "#ddc991", paddingTop: 16 }}
        >
          <AppText weight="bold">
            Change {index + 1} · التعديل {index + 1}
          </AppText>
          {(["mine", "theirs"] as const).map((choice) => (
            <View key={choice} style={{ gap: 8 }}>
              <Button
                title={
                  (choices[field.id] === choice ? "✓ " : "") +
                  (choice === "mine"
                    ? "Keep my version · احتفظي بتعديلي"
                    : "Keep teammate version · احتفظي بتعديل زميلتي")
                }
                variant="soft"
                disabled={busy}
                onPress={() => setChoices({ ...choices, [field.id]: choice })}
              />
              <AppText>{conflictText(field[choice])}</AppText>
            </View>
          ))}
        </View>
      ))}
      <Button
        title="Save reviewed draft · حفظ النسخة المراجعة"
        loading={busy}
        disabled={busy || conflict.merge.conflicts.some((f) => !choices[f.id])}
        onPress={async () => {
          setBusy(true);
          try {
            await onResolve(choices);
          } finally {
            setBusy(false);
          }
        }}
      />
    </Panel>
  );
}
