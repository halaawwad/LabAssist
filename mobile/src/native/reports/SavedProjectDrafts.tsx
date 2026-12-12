import { useState } from "react";
import { View } from "react-native";
import { Button, AppText } from "@/components";
import { Panel, kit } from "@/components/MobileKit";
import { Disclosure } from "@/components/Disclosure";
import { authClient } from "@/features/auth/client";
import { useLiveReportHistory } from "./liveProjectReports";
export function SavedProjectDrafts({
  reportId,
  kind,
  editable,
  reset,
}: {
  reportId: string;
  kind: "FINAL" | "PRESENTATION";
  editable: boolean;
  save: () => Promise<boolean>;
  reset: () => Promise<boolean>;
}) {
  const history = useLiveReportHistory();
  const [rows, setRows] = useState<{ id: string; name: string; savedAt: string }[]>([]),
    [pendingRemoval, setPendingRemoval] = useState<string | null>(null),
    [pendingOpen, setPendingOpen] = useState<string | null>(null),
    [pendingReset, setPendingReset] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setMessage("");
    try {
      await fn();
    } catch {
      setMessage("Could not complete the draft action. Your saved work is preserved.");
    } finally {
      setBusy(false);
    }
  }
  if (!history) return null;
  return (
    <Disclosure title="Saved drafts">
      <View style={kit.wrap}>
        <Button
          title="Refresh saved drafts"
          disabled={busy}
          onPress={() =>
            void run(async () =>
              setRows(
                await authClient.authorizedRequest(
                  `/projects/${reportId.split(":")[0]}/report-workspaces/${kind}/drafts`,
                ),
              ),
            )
          }
        />
        <Button
          title="Start new · ابدأ من جديد"
          disabled={!editable || busy}
          onPress={() => setPendingReset(true)}
        />
      </View>
      <AppText>
        Saved ideas for your team. Only Save Draft adds a saved idea; opening one does not save
        another copy.
      </AppText>
      {!!message && <AppText accessibilityRole="alert">{message}</AppText>}
      {pendingReset && (
        <Panel>
          <AppText>
            بدء مسودة جديدة بدون حفظ الحالية؟ المسودات المحفوظة سابقًا وسجل النسخ بيضلّوا موجودين.
            احفظي أولًا إذا بدك تحتفظي بالفكرة بقائمة المسودات.
          </AppText>
          <Button
            title="Start new without saving · ابدأ بدون حفظ"
            disabled={!editable || busy}
            onPress={() =>
              void run(async () => {
                if (!(await reset())) throw Error();
                setPendingReset(false);
                setMessage("New draft ready. No saved idea was added.");
              })
            }
          />
          <Button
            title="Cancel start new · إلغاء"
            variant="ghost"
            disabled={busy}
            onPress={() => setPendingReset(false)}
          />
        </Panel>
      )}

      {pendingOpen && (
        <Panel>
          <AppText>
            فتح هذه المسودة سيستبدل التعديلات غير المحفوظة. احفظيها أولًا إذا أردتِ الاحتفاظ بها. لن
            تُضاف نسخة محفوظة جديدة.
          </AppText>
          <Button
            title="Confirm open draft · تأكيد فتح المسودة"
            disabled={!editable || busy}
            onPress={() =>
              void run(async () => {
                if (!(await history.restore(reportId, pendingOpen))) throw Error();
                setPendingOpen(null);
                setMessage("Draft opened.");
              })
            }
          />
          <Button
            title="Cancel opening · إلغاء الفتح"
            variant="ghost"
            disabled={busy}
            onPress={() => setPendingOpen(null)}
          />
        </Panel>
      )}
      {rows.map((r) => (
        <Panel key={r.id}>
          <AppText>{r.name}</AppText>
          <AppText>{new Date(r.savedAt).toLocaleString()}</AppText>
          <Button
            title="Open draft"
            disabled={!editable || busy}
            onPress={() => setPendingOpen(r.id)}
          />
          {pendingRemoval === r.id ? (
            <View style={kit.stack}>
              <AppText>إزالة المسودة من القائمة؟ التقرير وسجل النسخ محفوظان.</AppText>
              <Button
                title="Confirm delete saved draft · تأكيد حذف المسودة"
                disabled={!editable || busy}
                onPress={() =>
                  void run(async () => {
                    await authClient.authorizedRequest(
                      `/projects/${reportId.split(":")[0]}/report-workspaces/${kind}/drafts/${r.id}`,
                      "DELETE",
                    );
                    setRows((current) => current.filter((d) => d.id !== r.id));
                    setPendingRemoval(null);
                  })
                }
              />
              <Button
                title="Cancel · إلغاء"
                variant="ghost"
                disabled={busy}
                onPress={() => setPendingRemoval(null)}
              />
            </View>
          ) : (
            <Button
              title="Delete saved draft · حذف المسودة المحفوظة"
              variant="ghost"
              disabled={!editable || busy}
              onPress={() => setPendingRemoval(r.id)}
            />
          )}
        </Panel>
      ))}
    </Disclosure>
  );
}
