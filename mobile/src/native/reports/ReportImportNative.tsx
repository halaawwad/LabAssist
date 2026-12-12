import { useState } from "react";
import { Platform } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { authClient } from "@/features/auth/client";
import { AppText, Button } from "@/components";
import { Panel } from "@/components/MobileKit";
import { reportImported } from "../../../../shared/reports/import-events";
export function ReportImportNative({
  projectId,
  kind,
  archived,
  onSaved,
}: {
  projectId: string;
  kind: "FINAL" | "PRESENTATION";
  archived?: boolean;
  onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  if (archived || authClient.account?.role !== "STUDENT") return null;
  return (
    <Panel>
      <AppText weight="bold">
        {kind === "FINAL"
          ? "Upload existing PDF · رفع تقرير جاهز"
          : "Upload PowerPoint · رفع عرض جاهز"}
      </AppText>
      <AppText>
        Original file saved as a team draft. Editor content and history are preserved. / يُحفظ الملف
        كمسودة للفريق مع الحفاظ على المحرر والسجل.
      </AppText>
      <Button
        title="Choose file · اختيار ملف"
        loading={busy}
        disabled={busy}
        onPress={async () => {
          setNotice("");
          const account = authClient.account?.id;
          try {
            const pick = await DocumentPicker.getDocumentAsync({
              type:
                kind === "FINAL"
                  ? "application/pdf"
                  : "application/vnd.openxmlformats-officedocument.presentationml.presentation",
              copyToCacheDirectory: true,
            });
            if (pick.canceled) return;
            const file = pick.assets[0];
            if (kind === "PRESENTATION" && !/\.pptx$/i.test(file.name)) {
              setNotice(
                "Open the .ppt in PowerPoint and Save As .pptx first. Nothing uploaded. / احفظي الملف بصيغة .pptx أولًا؛ لم يتم الرفع.",
              );
              return;
            }
            if ((file.size ?? 0) > 100000000) {
              setNotice("Maximum 100 MB");
              return;
            }
            setBusy(true);
            const doc: any = await authClient.authorizedRequest(
              "/projects/" + projectId + "/report-workspaces/" + kind,
            );
            const form = new FormData();
            if (Platform.OS === "web")
              form.append("file", await (await fetch(file.uri)).blob(), file.name);
            else
              form.append("file", {
                uri: file.uri,
                name: file.name,
                type: file.mimeType ?? "application/octet-stream",
              } as any);
            form.append("expectedRevision", String(doc.revision ?? -1));
            await authClient.authorizedRequest(
              "/projects/" + projectId + "/report-imports/" + kind,
              "POST",
              form,
            );
            if (authClient.account?.id !== account) return;
            reportImported();
            onSaved();
          } catch {
            setNotice(
              "Could not upload. Check file and connection. / تعذر الرفع؛ تحققي من الملف والاتصال.",
            );
          } finally {
            setBusy(false);
          }
        }}
      />
      {!!notice && <AppText accessibilityRole="alert">{notice}</AppText>}
    </Panel>
  );
}
