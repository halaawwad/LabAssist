import { useState } from "react";
import { View, ScrollView } from "react-native";
import { MobileModal } from "@/components/MobileModal";
import { AppText, Button } from "@/components";
import { Panel, SheetHeader, kit, useCopy } from "@/components/MobileKit";
import type { ReportVersionPage } from "../../../../shared/reports/useReportWorkspace";
import { useLiveReportHistory } from "./liveProjectReports";
export function ReportHistory({
  reportId,
  editable,
  onRestored,
}: {
  reportId: string;
  editable: boolean;
  onRestored?: () => void;
}) {
  const live = useLiveReportHistory(),
    t = useCopy();
  const [open, setOpen] = useState(false),
    [data, setData] = useState<ReportVersionPage>({ items: [], nextBefore: null }),
    [selected, setSelected] = useState<string | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  if (!live) return null;
  async function load(before?: number) {
    setBusy(true);
    try {
      const page = await live!.history(reportId, before);
      setData((current) => ({
        items: before ? [...current.items, ...page.items] : page.items,
        nextBefore: page.nextBefore,
      }));
      setError("");
    } catch {
      setError(t("Could not load version history. Retry.", "تعذر تحميل سجل النسخ. حاول مجددًا."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        variant="soft"
        title={t("Version history", "سجل النسخ")}
        onPress={() => {
          setOpen(true);
          setSelected(null);
          void load();
        }}
      />
      <MobileModal visible={open} onRequestClose={() => setOpen(false)}>
        <View style={[kit.stack, { padding: 16, flex: 1 }]}>
          <SheetHeader
            title={t("Project version history", "سجل نسخ المشروع")}
            onClose={() => setOpen(false)}
          />
          <AppText>
            {t(
              "Restoring creates a new draft and preserves all earlier versions. Unsaved edits will be replaced.",
              "الاسترجاع ينشئ مسودة جديدة ويحفظ النسخ القديمة. سيستبدل التعديلات غير المحفوظة.",
            )}
          </AppText>
          {!!error && <AppText accessibilityRole="alert">{error}</AppText>}
          <ScrollView contentContainerStyle={kit.stack}>
            {data.items.map((version) => (
              <Panel key={version.id}>
                <AppText>
                  {t("Version", "نسخة")} {version.number} ·{" "}
                  {new Date(version.savedAt).toLocaleString()}
                </AppText>
                <Button
                  title={t("Restore", "استرجاع")}
                  disabled={!editable || busy}
                  onPress={() => setSelected(version.id)}
                />
              </Panel>
            ))}
            {data.nextBefore && (
              <Button
                title={t("Load older versions", "تحميل نسخ أقدم")}
                disabled={busy}
                onPress={() => void load(data.nextBefore!)}
              />
            )}
            {selected && (
              <Button
                title={t("Confirm restore", "تأكيد الاسترجاع")}
                disabled={busy || !editable}
                onPress={async () => {
                  setBusy(true);
                  if (await live.restore(reportId, selected)) {
                    setOpen(false);
                    onRestored?.();
                  } else
                    setError(
                      t(
                        "Restore was not confirmed. Reload and retry; your earlier versions are preserved.",
                        "لم يتم تأكيد الاسترجاع. أعد التحميل والمحاولة؛ النسخ السابقة محفوظة.",
                      ),
                    );
                  setBusy(false);
                }}
              />
            )}
            {!!error && <Button title={t("Retry", "إعادة المحاولة")} onPress={() => void load()} />}
          </ScrollView>
        </View>
      </MobileModal>
    </>
  );
}
