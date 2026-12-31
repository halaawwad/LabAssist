import { reconcileReview, readableReviewEvidence, type ReviewFact } from "./review-facts";
import "./report-panels.css";
import { Sparkles } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ApiError, type SessionClient } from "../auth/session-client";
const PdfEditDialog = lazy(() =>
  import("./PdfEditDialog").then((m) => ({ default: m.PdfEditDialog })),
);
const PdfConvertDialog = lazy(() =>
  import("./PdfConvertDialog").then((m) => ({ default: m.PdfConvertDialog })),
);
type Source = { name: string; mime: string; base64: string; pages: number; sha256: string };
type Review = {
  status?: string;
  error?: string;
  result?: {
    consistencyFindings?: {
      firstEvidence: string;
      secondEvidence: string;
      explanation: string;
      suggestion: string;
    }[];
    projectContextChanged?: boolean;
    projectMatch?: {
      version: string;
      status: string;
      projectName: string;
      projectEvidence: string;
      reportEvidence: string;
      reportPage?: number;
      explanation: string;
      message: string;
      reviewScope: string;
    };
    reviewSchema?: number;
    reviewSource?: "uploaded_pdf" | "editor";
    assessmentMode?: string;
    pipelineVersion?: string;
    retrieval?: { method: string; totalChunks: number; selectedChunks: number };
    independentChecks?: { id: string; status: string; message: string; pages: number[] }[];
    summary: string;
    coverage: string;
    findings: {
      criterionId: string;
      requirement: string;
      status: string;
      evidence: string;
      issueEvidence?: string;
      pages?: number[];
      sections?: string[];
      suggestion: string;
    }[];
  };
};
export function SourceReportPanel({
  client,
  projectId,
  archived = false,
  kind = "FINAL",
  onSection,
  onSourceChange,
  mode = "full",
  autoConvert = false,
  onConvertStarted,
  nativeEditor = false,
  verifiedFacts = [],
}: {
  client: SessionClient;
  projectId: string;
  archived?: boolean;
  kind?: "FINAL" | "PRESENTATION";
  onSection?: (id: string) => void;
  onSourceChange?: (available: boolean) => void;
  mode?: "full" | "document" | "review";
  autoConvert?: boolean;
  onConvertStarted?: () => void;
  nativeEditor?: boolean;
  verifiedFacts?: ReviewFact[];
}) {
  const [converting, setConverting] = useState(false),
    [editorReady, setEditorReady] = useState(false);
  const [editing, setEditing] = useState(false),
    [canEdit, setCanEdit] = useState(false);
  const [refresh, setRefresh] = useState(0),
    [fileRevision, setFileRevision] = useState(-1);
  const [consent, setConsent] = useState(false);
  const [localChecks, setLocalChecks] = useState<
    NonNullable<NonNullable<Review["result"]>["independentChecks"]>
  >([]);
  useEffect(() => {
    const reload = () => setRefresh((n) => n + 1);
    window.addEventListener("labassist-report-imported", reload);
    window.addEventListener("labassist-report-restored", reload);
    return () => {
      window.removeEventListener("labassist-report-imported", reload);
      window.removeEventListener("labassist-report-restored", reload);
    };
  }, []);
  const [file, setFile] = useState<Source | null>(null),
    [url, setUrl] = useState(""),
    [review, setReview] = useState<Review>({}),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const owner = client.account?.id,
    seq = useRef(0);
  useEffect(() => {
    let active = true;
    const n = ++seq.current;
    setBusy(false);
    setCanEdit(false);
    setEditing(false);
    setConverting(false);
    setEditorReady(false);
    setFile(null);
    setReview({});
    setLocalChecks([]);
    if (kind === "FINAL" && mode !== "document")
      client
        .authorizedRequest<{
          independentChecks?: NonNullable<Review["result"]>["independentChecks"];
        }>(`/projects/${projectId}/report-sources/analysis`)
        .then((r) => {
          if (active && n === seq.current) setLocalChecks(r.independentChecks ?? []);
        })
        .catch(() => undefined);
    setError("");
    if (!archived && kind === "FINAL" && client.account?.role === "STUDENT")
      Promise.all([
        client.authorizedRequest<any>(`/projects/${projectId}/report-workspaces/FINAL`),
        client.authorizedRequest<any>(`/projects/${projectId}/report-workspaces/FINAL/window`),
      ])
        .then(([doc, window]) => {
          if (active && n === seq.current) {
            setEditorReady(!!doc.content?.sections?.some((s: any) => s.blocks?.length));
            setCanEdit(
              window.isOpen && (!window.closesAt || Date.parse(window.closesAt) > Date.now()),
            );
          }
        })
        .catch(() => undefined);
    if (!nativeEditor && mode !== "document")
      client
        .authorizedRequest<Review>(
          "/projects/" +
            projectId +
            ("/report-sources/review" + (kind === "FINAL" ? "" : "?kind=" + kind)),
        )
        .then((r) => {
          if (active) setReview(r);
        })
        .catch(() => undefined);
    client
      .authorizedRequest<Source | { available: false }>("/projects/" + projectId + "/report-sources/" + kind)
      .then((f) => {
        if (active && n === seq.current) {
          const source = "available" in f ? null : f;
          setFile(source);
          setFileRevision(refresh);
          onSourceChange?.(!!source);
        }
      })
      .catch((error) => {
        if (active && n === seq.current && error instanceof ApiError && error.status === 404)
          onSourceChange?.(false);
        if (active)
          setError(error instanceof ApiError && error.status === 404
            ? "The registered original report is missing."
            : "Could not load the original report. Retry by refreshing.");
      });
    return () => {
      active = false;
    };
  }, [client, projectId, owner, archived, refresh, kind]);
  const conversionAttempt = useRef("");
  useEffect(() => {
    const key = `${owner}:${projectId}:${file?.sha256}:${refresh}`;
    if (
      (autoConvert || nativeEditor) &&
      file &&
      canEdit &&
      fileRevision === refresh &&
      conversionAttempt.current !== key
    ) {
      conversionAttempt.current = key;
      setConverting(true);
      onConvertStarted?.();
    }
  }, [autoConvert, nativeEditor, file, canEdit, fileRevision, refresh]);
  useEffect(() => {
    if (!file) {
      setUrl("");
      return;
    }
    const bytes = Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0));
    const next = URL.createObjectURL(new Blob([bytes], { type: file.mime }));
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  async function run() {
    const n = seq.current;
    setBusy(true);
    setError("");
    try {
      const r = await client.authorizedRequest<Review>(
        "/projects/" +
          projectId +
          ("/report-sources/review" + (kind === "FINAL" ? "" : "?kind=" + kind)),
        "POST",
        {},
      );
      if (n === seq.current) setReview(r);
    } catch (cause) {
      if (n === seq.current)
        setError(
          cause instanceof ApiError && cause.status === 429
            ? "AI token limit reached. Try again after one minute; your report was not changed. / وصلنا حد الرموز بالدقيقة؛ أعيدي المحاولة بعد دقيقة. التقرير لم يتغيّر."
            : "AI review unavailable or quota reached. Retry later; your report was not changed.",
        );
    } finally {
      if (n === seq.current) setBusy(false);
    }
  }
  const labels: Record<string, string> = {
    present: "Evidence found · موجود",
    partial: "Needs improvement · يحتاج تحسين",
    missing: "Missing · ناقص",
    not_applicable: "Not applicable · لا ينطبق",
    needs_manual_check: "Manual verification · تحقق يدوي",
  };
  const findings = reconcileReview(
    review.result?.findings ?? [],
    verifiedFacts,
    review.result?.reviewSource,
  );
  const passed = findings.filter((f) => f.status === "present").length;
  const outdated =
    !!review.result &&
    (review.result.reviewSchema !== 2 ||
      review.result.projectMatch?.version !== "project-match-v2" ||
      review.result.projectContextChanged === true ||
      (kind === "FINAL" && review.result.pipelineVersion !== "report-evidence-grounded-v8"));
  if (nativeEditor)
    return (
      <>
        {error && <p role="alert">{error}</p>}
        {file && converting && (
          <Suspense fallback={<p role="status">نقل التقرير إلى المحرّر…</p>}>
            <PdfConvertDialog
              client={client}
              projectId={projectId}
              file={file}
              automatic
              onClose={() => setConverting(false)}
            />
          </Suspense>
        )}
      </>
    );
  if (mode === "document" && !file) return error ? <p role="alert">{error}</p> : null;
  return (
    <section
      aria-label="Original report and advisory review"
      className={`report-source-card ${mode === "review" ? "report-review-clean" : ""}`}
    >
      {mode !== "review" && file && (
        <>
          <h3 data-imported-final={kind === "FINAL" ? "true" : undefined}>
            Uploaded {kind === "FINAL" ? "report · التقرير الأصلي" : "presentation · العرض الأصلي"}
          </h3>
          <p>
            {file.name} · {file.pages} {kind === "FINAL" ? "pages" : "slides"} ·{" "}
            {canEdit ? "Editable draft" : "Read only"}
          </p>
          <p>
            The uploaded/source file is preserved unchanged. Archive demonstration activity is
            separate from the original file.
          </p>
          {kind === "FINAL" && (
            <p>
              Keep the original PDF, or import its content into our report editor with the
              university cover and editable sections. / احتفظي بالملف الأصلي أو انقلي محتواه إلى
              محرّرنا بأقسامه وكفر الجامعة.
            </p>
          )}
          {url && (
            <>
              <a href={url} download={file.name}>
                Download original {kind === "FINAL" ? "PDF" : "PPTX"}
              </a>
              {kind === "FINAL" && (
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ display: "inline-block", marginInlineStart: 16 }}
                >
                  Open PDF in full window · فتح PDF كامل
                </a>
              )}
              {kind === "FINAL" && (
                <iframe
                  title="Original submitted report PDF"
                  src={url + "#view=Fit&toolbar=0&navpanes=0"}
                  style={{
                    width: "100%",
                    height: "clamp(480px, 72dvh, 960px)",
                    border: 0,
                    marginTop: 12,
                  }}
                />
              )}
            </>
          )}
        </>
      )}
      {mode !== "review" && file && canEdit && kind === "FINAL" && (
        <button className="report-action-button" onClick={() => setConverting(true)}>
          Import into report editor · نقل للمحرر الأصلي
        </button>
      )}
      {file && converting && (
        <Suspense fallback={<p role="status">Loading conversion…</p>}>
          <PdfConvertDialog
            client={client}
            projectId={projectId}
            file={file}
            onClose={() => setConverting(false)}
          />
        </Suspense>
      )}
      {mode === "full" && file && canEdit && kind === "FINAL" && (
        <button className="report-action-button" onClick={() => setEditing(true)}>
          Edit PDF · تعديل الملف
        </button>
      )}
      {file && editing && (
        <Suspense fallback={<p role="status">Loading PDF editor…</p>}>
          <PdfEditDialog
            client={client}
            projectId={projectId}
            file={file}
            onClose={() => setEditing(false)}
          />
        </Suspense>
      )}
      {mode !== "document" && (
        <div className="report-review-layout report-review-clean">
          <div className="report-review-main">
            <div className="report-ai-heading">
              <span className="report-action-icon report-ai-icon">
                <Sparkles size={21} />
              </span>
              <div>
                <span className="report-action-eyebrow">A SECOND LOOK</span>
                <h3>AI advisory review · مراجعة استرشادية</h3>
              </div>
              <span className="report-optional-tag">Optional</span>
            </div>
            <p>
              {kind === "FINAL"
                ? "Check your report against the university structure and get suggestions."
                : "Get suggestions on slide structure and clarity."}{" "}
              Your file stays unchanged.
            </p>
            {!archived && (file || editorReady) && (
              <label className="report-ai-consent">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                />{" "}
                Send report extracts and project description to Groq · أوافق على إرسال مقتطفات
                التقرير ووصف المشروع لفحص التطابق والمراجعة
              </label>
            )}
            {client.account?.role === "STUDENT" && (
              <button
                type="button"
                disabled={
                  ((review.status !== "SUCCEEDED" || outdated) &&
                    !archived &&
                    ((!file && !editorReady) || !consent)) ||
                  busy ||
                  review.status === "PENDING"
                }
                onClick={() => {
                  if (review.status === "SUCCEEDED" && !outdated) {
                    const result = document.getElementById(
                      "review-details-" + projectId + "-" + kind,
                    );
                    result?.scrollIntoView({ behavior: "smooth", block: "start" });
                    result?.querySelector("details")?.setAttribute("open", "");
                  } else void run();
                }}
                className="report-action-button report-ai-button"
              >
                {busy
                  ? "Reviewing…"
                  : outdated
                    ? "Update review · تحديث المراجعة"
                    : review.status === "SUCCEEDED"
                      ? "View review details · عرض تفاصيل المراجعة"
                      : "Review report with AI · مراجعة التقرير"}
              </button>
            )}
            {!archived && (
              <p>
                {file || editorReady
                  ? "Advisory suggestions only. Layout and uncertain findings need manual review."
                  : "Upload a file first to enable the review."}
              </p>
            )}
            {review.status === "FAILED" && <p role="alert">{review.error}</p>}
            {error && <p role="alert">{error}</p>}
            {(!review.result || outdated) && localChecks.length > 0 && (
              <details className="report-finding">
                <summary>Independent document checks · فحوص المستند المستقلة</summary>
                <p>تعمل هذه الفحوص بدون إرسال التقرير لأي خدمة AI. اكتشاف القسم لا يثبت اكتماله.</p>
                {localChecks.map((check) => (
                  <p key={check.id}>
                    {check.message}
                    {check.pages.length ? ` — الصفحات: ${check.pages.join(", ")}` : ""}
                  </p>
                ))}
              </details>
            )}
            {!outdated && review.result?.projectMatch && (
              <section
                className="report-review-explainer report-project-match"
                data-status={review.result.projectMatch.status}
                aria-label="مطابقة التقرير مع المشروع"
                role={review.result.projectMatch.status === "mismatch" ? "alert" : "status"}
              >
                <h3>
                  {review.result.projectMatch.status === "mismatch"
                    ? "التقرير لا يبدو متعلقًا بمشروعك"
                    : review.result.projectMatch.status === "aligned"
                      ? "فكرة التقرير متوافقة مع المشروع"
                      : "تطابق فكرة التقرير يحتاج تأكيدًا"}
                </h3>
                <p>
                  <strong>المشروع المحدد: {review.result.projectMatch.projectName}</strong>
                </p>
                <p>{review.result.projectMatch.message}</p>
                <p>{review.result.projectMatch.explanation}</p>
                {review.result.projectMatch.projectEvidence && (
                  <p>
                    <strong>من وصف المشروع: </strong>
                    {review.result.projectMatch.projectEvidence}
                  </p>
                )}
                {review.result.projectMatch.reportEvidence && (
                  <p>
                    <strong>
                      من التقرير
                      {review.result.projectMatch.reportPage
                        ? ` — صفحة ${review.result.projectMatch.reportPage}`
                        : ""}
                      :{" "}
                    </strong>
                    {review.result.projectMatch.reportEvidence}
                  </p>
                )}
              </section>
            )}
            {!outdated && !!review.result?.consistencyFindings?.length && (
              <details className="report-finding">
                <summary>اتساق محتوى التقرير — نقاط تحتاج توضيحًا</summary>
                {review.result.consistencyFindings.map((item, i) => (
                  <div key={i}>
                    <p>{item.explanation}</p>
                    <blockquote>{item.firstEvidence}</blockquote>
                    <blockquote>{item.secondEvidence}</blockquote>
                    <p>{item.suggestion}</p>
                  </div>
                ))}
              </details>
            )}
            {review.result && (
              <>
                <div
                  id={"review-details-" + projectId + "-" + kind}
                  className="report-review-explainer"
                >
                  <strong>
                    {outdated
                      ? "Saved review needs updating · المراجعة المحفوظة تحتاج تحديثًا"
                      : review.result.projectMatch?.reviewScope === "document_only"
                        ? "فحص عام للملف — ليس تقييمًا للمشروع"
                        : "Review ready · المراجعة جاهزة"}
                  </strong>
                  <p>
                    {review.result.reviewSource === "uploaded_pdf"
                      ? "المصدر: ملف PDF المرفوع والمحـفوظ. حقول المحرر وتعديلاته غير المصدّرة لا تغيّر حكم هذا الملف."
                      : "المصدر: محتوى المحرر المحفوظ."}
                  </p>
                  <p>
                    هاي ملاحظات استرشادية، مش علامة أو موافقة من المشرف. افتحي أي بند تحت لتشوفي
                    الدليل والاقتراح؛ البنود غير المؤكدة بدها مراجعة يدوية.
                  </p>
                  {!outdated && (
                    <div className="report-review-counts">
                      <span>
                        {findings.filter((f) => f.status === "present").length} Evidence found
                      </span>
                      <span>
                        {findings.filter((f) => f.status === "partial").length} Needs improvement
                      </span>
                      <span>
                        {findings.filter((f) => f.status === "missing").length} Missing · ناقص
                      </span>
                      <span>
                        {
                          findings.filter(
                            (f) =>
                              !["present", "partial", "missing", "not_applicable"].includes(
                                f.status,
                              ),
                          ).length
                        }{" "}
                        To verify
                      </span>
                    </div>
                  )}
                </div>
                <details className="report-finding">
                  <summary>Review summary · ملخص المراجعة</summary>
                  <p>
                    {outdated
                      ? "هذه مراجعة قديمة. حدّثي المراجعة للتحقق من الاقتباسات والصفحات قبل اعتماد نتيجتها."
                      : verifiedFacts.length && review.result.reviewSource !== "uploaded_pdf"
                        ? `Evidence found: ${passed}; needs improvement: ${findings.filter((f) => f.status === "partial").length}; missing: ${findings.filter((f) => f.status === "missing").length}; verify manually: ${findings.filter((f) => f.status === "needs_manual_check").length}. Current editor checks take precedence over the saved AI suggestions.`
                        : review.result.summary}
                  </p>
                </details>
                <p>{review.result.coverage}</p>
                {!outdated && !!review.result.independentChecks?.length && (
                  <details className="report-finding">
                    <summary>Independent document checks · فحوص المستند المستقلة</summary>
                    <p>
                      هذه فحوص برمجية منفصلة عن النموذج؛ اكتشاف القسم ليس علامة أو إثبات اكتماله.
                    </p>
                    {review.result.independentChecks.map((check) => (
                      <p key={check.id}>
                        {check.status === "detected"
                          ? "تم الكشف"
                          : check.status === "warning"
                            ? "تنبيه"
                            : "يحتاج تحققًا"}
                        : {check.message}
                        {check.pages.length > 0 ? ` — الصفحات: ${check.pages.join(", ")}` : ""}
                      </p>
                    ))}
                  </details>
                )}
                <div className="report-findings-grid">
                  {findings.map((f) => (
                    <details key={f.criterionId} className="report-finding">
                      <summary>
                        {f.criterionId} · {labels[f.status] || f.status}
                      </summary>
                      <p>{f.requirement}</p>
                      {!!f.sections?.length && (
                        <p className="report-evidence-pages">
                          Sections · الأقسام: {f.sections.join(", ")}
                        </p>
                      )}
                      {!!f.pages?.length && (
                        <p className="report-evidence-pages">
                          Pages · الصفحات: {f.pages.join(", ")}
                        </p>
                      )}
                      {f.evidence && (
                        <blockquote>{readableReviewEvidence(f.criterionId, f.evidence)}</blockquote>
                      )}
                      {f.issueEvidence && (
                        <blockquote>
                          <strong>دليل الملاحظة: </strong>
                          {f.issueEvidence}
                        </blockquote>
                      )}
                      <p dir="auto">{f.suggestion}</p>
                      {onSection && !archived && !file && (
                        <button
                          type="button"
                          onClick={() =>
                            onSection(
                              ["standards", "constraints"].includes(f.criterionId)
                                ? "methodology"
                                : f.criterionId,
                            )
                          }
                        >
                          Open section · افتح القسم
                        </button>
                      )}
                    </details>
                  ))}
                </div>
              </>
            )}
          </div>
          {review.result && (
            <aside className="report-review-score" aria-label="Report evidence summary">
              <h3>Evidence summary · ملخص الأدلة</h3>
              {!outdated && (
                <>
                  <p>Evidence review, not a grade · مراجعة أدلة وليست علامة</p>
                  <small>
                    {findings.length} متطلبًا للمراجعة. وجود دليل لا يثبت استيفاء جميع تفاصيل
                    المتطلب.
                  </small>
                  {[
                    ["present", "Evidence found · يوجد دليل"],
                    ["partial", "Needs improvement · يحتاج تحسين"],
                    ["missing", "Missing · ناقص"],
                    ["needs_manual_check", "To verify · بحاجة تحقق"],
                    ["not_applicable", "Not applicable · لا ينطبق"],
                  ].map(([status, label]) => (
                    <div className={"report-score-row status-" + status} key={status}>
                      <span>{label}</span>
                      <b>{findings.filter((f) => f.status === status).length}</b>
                    </div>
                  ))}
                </>
              )}
              {outdated && (
                <p role="status">Older review — update before relying on its findings.</p>
              )}
              <p>البنود غير المحسومة ليست أخطاء مؤكدة، ولا تُحسب مستوفاة بدون دليل.</p>
              <details>
                <summary>Review basis · أساس المراجعة</summary>
                {outdated ? (
                  <p>المراجعة القديمة لا تمثل تحققًا حاليًا من الملف وسياق المشروع؛ حدّثيها قبل الاعتماد على نتائجها.</p>
                ) : (
                  <p>
                    تُربط مقتطفات النص ببنود قائمة التقرير أو العرض المضبوطة في LabAssist.
                    وجود اقتباس يدعم ملاحظة على المحتوى، ولا يثبت جودة النتائج التجريبية أو
                    استيفاء مخرجات ABET. التنسيق البصري وصحة التجارب والقرار الأكاديمي
                    تحتاج مراجعة المشرف. هذه النتيجة لا تؤكد بنود قائمة المشرف تلقائيًا.
                  </p>
                )}
              </details>
            </aside>
          )}
        </div>
      )}
    </section>
  );
}
