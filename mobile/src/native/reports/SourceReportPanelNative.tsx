import { useEffect, useState } from "react";
import { View, ScrollView, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { MobileModal as Modal } from "@/components/MobileModal";
import { AppText, Button } from "@/components";
import { Panel, kit } from "@/components/MobileKit";
import { authClient } from "@/features/auth/client";
import { useNativeSession } from "@/state/NativeSession";
import PdfDocument from "./PdfDocument";
import { storePDF, sharePDF } from "./pdfFiles";
export function SourceReportPanelNative({
  projectId,
  archived,
  kind = "FINAL",
}: {
  projectId: string;
  archived: boolean;
  kind?: "FINAL" | "PRESENTATION";
}) {
  const { account } = useNativeSession(),
    screen = useWindowDimensions();
  const [review, setReview] = useState<any>({}),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [uri, setUri] = useState(""),
    [open, setOpen] = useState(false),
    [sections, setSections] = useState<any[]>([]),
    [hasSource, setHasSource] = useState(false),
    [consent, setConsent] = useState(false);
  useEffect(() => {
    let active = true;
    // Clear external review data on project identity change to avoid displaying another team review.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReview({});
    setHasSource(false);
    authClient
      .authorizedRequest<any>("/projects/" + projectId + "/report-sources/" + kind + "/sections")
      .then((r) => {
        if (active) {
          setHasSource(!!r.name);
          setSections(r.sections ?? []);
        }
      })
      .catch(() => undefined);
    setError("");
    authClient
      .authorizedRequest(
        "/projects/" +
          projectId +
          ("/report-sources/review" + (kind === "FINAL" ? "" : "?kind=" + kind)),
      )
      .then((r) => {
        if (active) setReview(r);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [projectId, account?.id, kind]);
  if (!account) return null;
  async function original(download: boolean) {
    setBusy(true);
    try {
      const f = await authClient.authorizedRequest<{ base64: string; name: string; pages: number }>(
        "/projects/" + projectId + "/report-sources/FINAL",
      );
      const next = await storePDF("data:application/pdf;base64," + f.base64, f.name);
      setUri(next);
      if (download) await sharePDF(next);
      else setOpen(true);
    } catch {
      setError("Could not load the original report. Retry. / تعذر فتح التقرير الأصلي.");
    } finally {
      setBusy(false);
    }
  }
  async function run() {
    setBusy(true);
    setError("");
    try {
      setReview(
        await authClient.authorizedRequest(
          "/projects/" +
            projectId +
            ("/report-sources/review" + (kind === "FINAL" ? "" : "?kind=" + kind)),
          "POST",
          {},
        ),
      );
    } catch {
      setError(
        "AI unavailable or quota reached; report unchanged. / المراجعة غير متاحة؛ لم يتغير التقرير.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel>
      {kind === "FINAL" && (archived || hasSource) && (
        <>
          <AppText variant="heading">Original submitted report · التقرير الأصلي</AppText>
          <AppText>
            Read only · university original. Demo activity records, manual checklists and supervisor
            approvals are demonstration data.
          </AppText>
          <View style={kit.wrap}>
            <Button
              title="Open original PDF · فتح الأصلي"
              disabled={busy}
              onPress={() => void original(false)}
            />
            <Button
              title="Download original PDF"
              variant="soft"
              disabled={busy}
              onPress={() => void original(true)}
            />
          </View>
        </>
      )}
      {sections.map((s) => (
        <View key={s.id} style={{ paddingVertical: 8 }}>
          <AppText weight="bold">
            {s.id} ·{" "}
            {s.pages?.length ? "Pages " + s.pages.join(", ") : "Manual verification · تحقق يدوي"}
          </AppText>
          <AppText variant="caption">{s.requirement}</AppText>
        </View>
      ))}
      <AppText variant="heading">AI advisory review · مراجعة استرشادية</AppText>
      <AppText>
        {kind === "FINAL" ? "University Word form (2025)." : "Presentation structure and clarity."}{" "}
        Suggestions only; no text edits or official grade. Review uses selected extracts.
      </AppText>
      {hasSource && !archived && (
        <Button
          title={
            consent
              ? "✓ Sending extracts to Groq allowed"
              : "Allow sending report extracts to Groq · السماح بإرسال مقتطفات للمراجعة"
          }
          onPress={() => setConsent((v) => !v)}
        />
      )}
      {account.role === "STUDENT" && (
        <Button
          title={
            review.status === "SUCCEEDED"
              ? "Review saved · المراجعة محفوظة"
              : "Review with AI · مراجعة AI"
          }
          loading={busy}
          disabled={(!archived && (!hasSource || !consent)) || busy}
          onPress={() => void run()}
        />
      )}
      {!!error && <AppText accessibilityRole="alert">{error}</AppText>}
      {review.result && (
        <>
          <AppText>{review.result.summary}</AppText>
          <AppText variant="caption">{review.result.coverage}</AppText>
          {review.result.findings.map((f: any) => (
            <View key={f.criterionId} style={{ paddingVertical: 8 }}>
              <AppText>
                {f.criterionId} · {f.status}
              </AppText>
              <AppText>{f.suggestion}</AppText>
              {!!f.evidence && <AppText variant="caption">{f.evidence}</AppText>}
            </View>
          ))}
        </>
      )}
      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: "white" }}>
          <Button title="Close original report" onPress={() => setOpen(false)} />
          {!!uri && (
            <View style={{ height: screen.height - 120 }}>
              <PdfDocument uri={uri} />
            </View>
          )}
        </SafeAreaView>
      </Modal>
    </Panel>
  );
}
