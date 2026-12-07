import { ApiError } from "../../../../shared/auth/session-client";
import {
  reconcileReview,
  readableReviewEvidence,
  type ReviewFact,
} from "../../../../shared/reports/review-facts";
import { Disclosure } from "@/components/Disclosure";
import { useEffect, useState } from "react";
import { View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { MobileModal as Modal } from "@/components/MobileModal";
import { AppText, Button } from "@/components";
import { Panel, kit, useCopy } from "@/components/MobileKit";
import { authClient } from "@/features/auth/client";
import { useNativeSession } from "@/state/NativeSession";
import PdfDocument from "./PdfDocument";
import { storePDF, sharePDF } from "./pdfFiles";
export function SourceReportPanelNative({
  projectId,
  archived,
  kind = "FINAL",
  verifiedFacts = [],
}: {
  verifiedFacts?: ReviewFact[];
  projectId: string;
  archived: boolean;
  kind?: "FINAL" | "PRESENTATION";
}) {
  const t = useCopy();
  const { account } = useNativeSession(),
    screen = useWindowDimensions();
  const [localChecks, setLocalChecks] = useState<any[]>([]);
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
    setLocalChecks([]);
    if (kind === "FINAL")
      authClient
        .authorizedRequest<any>(`/projects/${projectId}/report-sources/analysis`)
        .then((r) => {
          if (active) setLocalChecks(r.independentChecks ?? []);
        })
        .catch(() => undefined);
    setHasSource(false);
    setSections([]);
    setUri("");
    setOpen(false);
    setConsent(false);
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
  const findings = reconcileReview(
    (review.result?.findings ?? []).map((f: any) => ({
      ...f,
      evidence: f.evidence ?? "",
      suggestion: f.suggestion ?? "",
    })),
    verifiedFacts,
    review.result?.reviewSource,
  );
  const passed = findings.filter((f: any) => f.status === "present").length;
  const outdated =
    !!review.result &&
    (review.result.reviewSchema !== 2 ||
      review.result.projectMatch?.version !== "project-match-v2" ||
      review.result.projectContextChanged === true ||
      (kind === "FINAL" && review.result.pipelineVersion !== "report-evidence-grounded-v8"));
  const names: Record<string, [string, string]> = {
    cover: ["Cover", "الغلاف"],
    acknowledgment: ["Acknowledgment", "الشكر والتقدير"],
    disclaimer: ["University disclaimer", "إخلاء المسؤولية"],
    contents: ["Table of contents", "فهرس المحتويات"],
    figures: ["List of figures", "فهرس الصور"],
    tables: ["List of tables", "فهرس الجداول"],
    abbreviations: ["Abbreviations", "الاختصارات"],
    abstract: ["Abstract", "الملخص"],
    introduction: ["Introduction", "المقدمة"],
    background: ["Background", "الخلفية النظرية"],
    methodology: ["Methodology", "المنهجية"],
    standards: ["Engineering standards", "المعايير الهندسية"],
    constraints: ["Design constraints", "قيود التصميم"],
    results: ["Results", "النتائج"],
    discussion: ["Discussion", "المناقشة"],
    conclusions: ["Conclusions", "الاستنتاجات"],
    references: ["References", "المراجع"],
  };
  const statuses: Record<string, [string, string]> = {
    present: ["Evidence found", "موجود"],
    partial: ["Needs improvement", "يحتاج تحسين"],
    missing: ["Missing", "ناقص"],
    needs_manual_check: ["To verify", "بحاجة تحقق"],
    not_applicable: ["Not applicable", "لا ينطبق"],
  };
  if (!account || kind === "PRESENTATION") return null;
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
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.status === 429
          ? "AI token limit reached. Try again after one minute; report unchanged. / وصلنا حد الرموز بالدقيقة؛ أعيدي المحاولة بعد دقيقة. التقرير لم يتغيّر."
          : "AI unavailable or quota reached; report unchanged. / المراجعة غير متاحة؛ لم يتغير التقرير.",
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
          <AppText tone="muted">
            {archived
              ? t("Archived original · Read only", "التقرير الأصلي المؤرشف · للقراءة فقط")
              : t("Your original uploaded file is preserved.", "ملفك الأصلي محفوظ كما رفعته.")}
          </AppText>
          {archived && (
            <Disclosure title={t("About archive data", "عن بيانات الأرشيف")}>
              <AppText variant="caption" tone="muted">
                {t(
                  "The university report is original. Activity records, checklists and approvals are demo data.",
                  "تقرير الجامعة أصلي. سجلات النشاط وقوائم التحقق والموافقات بيانات توضيحية.",
                )}
              </AppText>
            </Disclosure>
          )}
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
      {sections.length > 0 && (
        <Disclosure title={t("Detected report sections", "أقسام التقرير المكتشفة")}>
          {sections.map((section) => (
            <View key={section.id} style={{ gap: 4, paddingVertical: 8 }}>
              <AppText weight="semibold">
                {names[section.id] ? t(...names[section.id]) : section.id}
              </AppText>
              <AppText variant="caption" tone="muted">
                {section.pages?.length
                  ? `${t("Pages", "الصفحات")} ${section.pages.join(", ")}`
                  : t("Verify in the report", "تحققي منه في التقرير")}
              </AppText>
            </View>
          ))}
        </Disclosure>
      )}
      <AppText variant="heading">AI advisory review · مراجعة استرشادية</AppText>
      <AppText>
        {kind === "FINAL" ? "University Word form (2025)." : "Presentation structure and clarity."}{" "}
        Suggestions only; no text edits or official grade. Review uses selected extracts.
      </AppText>
      {hasSource && !archived && (
        <Button
          title={
            consent
              ? "✓ Report extracts and project description allowed"
              : "السماح بإرسال مقتطفات التقرير ووصف المشروع إلى Groq لفحص التطابق والمراجعة"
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
      {(!review.result || outdated) && localChecks.length > 0 && (
        <Disclosure title={t("Independent document checks", "فحوص المستند المستقلة")}>
          <AppText>
            فحوص محلية بدون إرسال التقرير لأي خدمة AI؛ اكتشاف القسم لا يثبت اكتماله.
          </AppText>
          {localChecks.map((check: any) => (
            <AppText key={check.id}>
              {check.message + (check.pages.length ? " — الصفحات: " + check.pages.join(", ") : "")}
            </AppText>
          ))}
        </Disclosure>
      )}
      {!outdated && review.result?.projectMatch && (
        <View
          style={{
            gap: 10,
            padding: 16,
            borderRadius: 16,
            backgroundColor:
              review.result.projectMatch.status === "mismatch" ? "#fff2dc" : "#eff4e8",
          }}
        >
          <AppText weight="bold">
            {review.result.projectMatch.status === "mismatch"
              ? "التقرير لا يبدو متعلقًا بمشروعك"
              : review.result.projectMatch.status === "aligned"
                ? "فكرة التقرير متوافقة مع المشروع"
                : "تطابق فكرة التقرير يحتاج تأكيدًا"}
          </AppText>
          <AppText>المشروع المحدد: {review.result.projectMatch.projectName}</AppText>
          <AppText>{review.result.projectMatch.message}</AppText>
          <AppText>{review.result.projectMatch.explanation}</AppText>
          {!!review.result.projectMatch.projectEvidence && (
            <AppText>من وصف المشروع: {review.result.projectMatch.projectEvidence}</AppText>
          )}
          {!!review.result.projectMatch.reportEvidence && (
            <AppText>
              من التقرير
              {review.result.projectMatch.reportPage
                ? ` — صفحة ${review.result.projectMatch.reportPage}`
                : ""}
              : {review.result.projectMatch.reportEvidence}
            </AppText>
          )}
        </View>
      )}
      {!outdated && !!review.result?.consistencyFindings?.length && (
        <Disclosure title="اتساق محتوى التقرير — نقاط تحتاج توضيحًا">
          {review.result.consistencyFindings.map((item: any, i: number) => (
            <View key={i} style={{ gap: 8 }}>
              <AppText>{item.explanation}</AppText>
              <AppText>{item.firstEvidence}</AppText>
              <AppText>{item.secondEvidence}</AppText>
              <AppText>{item.suggestion}</AppText>
            </View>
          ))}
        </Disclosure>
      )}
      {review.result && (
        <View style={{ gap: 16 }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 18,
              padding: 16,
              backgroundColor: "#eff4e8",
              borderRadius: 16,
            }}
          >
            {!outdated && <AppText>—</AppText>}
            <View style={{ flex: 1, gap: 6 }}>
              <AppText weight="bold">
                {review.result.projectMatch?.reviewScope === "document_only"
                  ? "فحص عام للملف — ليس تقييمًا للمشروع"
                  : t("Requirement review", "مراجعة المتطلبات")}
              </AppText>
              <AppText>
                {outdated
                  ? t("Saved review needs updating", "المراجعة المحفوظة تحتاج تحديثًا")
                  : `${passed} ${t("criteria with evidence; not a grade", "بنود لها دليل؛ ليست علامة")}`}
              </AppText>
              <AppText variant="caption" tone="muted">
                {t(
                  "Advisory, not a grade. Uncertain items need verification.",
                  "مراجعة استرشادية وليست علامة. البنود غير المؤكدة تحتاج تحققًا.",
                )}
              </AppText>
            </View>
          </View>
          {outdated && (
            <AppText
              accessibilityRole="alert"
              style={{ backgroundColor: "#fff2dc", padding: 14, borderRadius: 12 }}
            >
              {t(
                "This saved review uses an earlier review format. It may not reflect the current report. Run a new review to update it.",
                "هذه مراجعة محفوظة بصيغة قديمة وقد لا تعكس التقرير الحالي. أعيدي المراجعة لتحديثها.",
              )}
            </AppText>
          )}
          <AppText>
            {review.result.reviewSource === "uploaded_pdf"
              ? "المصدر: ملف PDF المرفوع؛ حقول المحرر وتعديلاته غير المصدرة لا تغيّر حكم الملف."
              : "المصدر: محتوى المحرر المحفوظ."}
          </AppText>
          <Disclosure title={t("Review summary", "ملخص المراجعة")}>
            <AppText>
              {outdated
                ? t("Saved review needs updating", "المراجعة المحفوظة تحتاج تحديثًا")
                : review.result.summary}
            </AppText>
            <AppText variant="caption" tone="muted">
              {review.result.coverage}
            </AppText>
          </Disclosure>
          {!outdated && !!review.result.independentChecks?.length && (
            <Disclosure title={t("Independent document checks", "فحوص المستند المستقلة")}>
              <AppText>فحوص برمجية منفصلة عن النموذج؛ اكتشاف القسم لا يثبت اكتماله.</AppText>
              {review.result.independentChecks.map((check: any) => (
                <AppText key={check.id} style={{ lineHeight: 23 }}>
                  {(check.status === "detected"
                    ? "تم الكشف"
                    : check.status === "warning"
                      ? "تنبيه"
                      : "يحتاج تحققًا") +
                    ": " +
                    check.message +
                    (check.pages.length ? " — الصفحات: " + check.pages.join(", ") : "")}
                </AppText>
              ))}
            </Disclosure>
          )}
          {findings.map((finding: any) => {
            const label = names[finding.criterionId];
            const status = statuses[finding.status] ?? statuses.needs_manual_check;
            const suggestion = /^(لا توجد اقتراحات|no suggestions)\.?$/i.test(
              finding.suggestion.trim(),
            )
              ? ""
              : finding.suggestion;
            return (
              <Disclosure
                key={finding.criterionId}
                title={`${label ? t(...label) : finding.criterionId} · ${t(...status)}`}
              >
                {!!suggestion && (
                  <AppText style={{ fontSize: 15, lineHeight: 24 }}>{suggestion}</AppText>
                )}
                {!!finding.evidence && (
                  <View
                    style={{ padding: 14, borderRadius: 12, backgroundColor: "#f1f3ed", gap: 6 }}
                  >
                    <AppText weight="semibold">{t("Evidence", "الدليل")}</AppText>
                    <AppText style={{ lineHeight: 23 }}>
                      {readableReviewEvidence(finding.criterionId, finding.evidence)}
                    </AppText>
                  </View>
                )}
                {!!finding.issueEvidence && (
                  <AppText>{"دليل الملاحظة: " + finding.issueEvidence}</AppText>
                )}
                {!suggestion && !finding.evidence && (
                  <AppText tone="muted">
                    {t(
                      "Check this requirement in the report; the saved review provides no supporting detail.",
                      "راجعي هذا البند في التقرير؛ المراجعة المحفوظة لا توفر تفاصيل تدعمه.",
                    )}
                  </AppText>
                )}
              </Disclosure>
            );
          })}
        </View>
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
