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
  save,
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
          title="Save & start new"
          disabled={!editable || busy}
          onPress={() =>
            void run(async () => {
              if (!(await save()) || !(await reset())) throw Error();
              setMessage("Previous idea saved. New draft ready.");
            })
          }
        />
      </View>
      <AppText>Saved ideas for your team, separate from edit history.</AppText>
      {!!message && <AppText accessibilityRole="alert">{message}</AppText>}
      {rows.map((r) => (
        <Panel key={r.id}>
          <AppText>{r.name}</AppText>
          <AppText>{new Date(r.savedAt).toLocaleString()}</AppText>
          <Button
            title="Open draft"
            disabled={!editable || busy}
            onPress={() =>
              void run(async () => {
                if (!(await save()) || !(await history.restore(reportId, r.id))) throw Error();
                setMessage("Draft opened.");
              })
            }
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
