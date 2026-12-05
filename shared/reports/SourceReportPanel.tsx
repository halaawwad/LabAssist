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
    reviewSchema?: number;
    summary: string;
    coverage: string;
    findings: {
      criterionId: string;
      requirement: string;
      status: string;
      evidence: string;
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
              doc.state !== "SUBMITTED" &&
                window.isOpen &&
                (!window.closesAt || Date.parse(window.closesAt) > Date.now()),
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
      .authorizedRequest<Source>("/projects/" + projectId + "/report-sources/" + kind)
      .then((f) => {
        if (active && n === seq.current) {
          setFile(f);
          setFileRevision(refresh);
          onSourceChange?.(true);
        }
      })
      .catch((error) => {
        if (active && n === seq.current && error instanceof ApiError && error.status === 404)
          onSourceChange?.(false);
        if (active && (archived || !(error instanceof ApiError) || error.status !== 404))
          setError("Could not load the original report. Retry by refreshing.");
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
    } catch {
      if (n === seq.current)
        setError(
          "AI review unavailable or quota reached. Retry later; your report was not changed.",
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
  const findings = reconcileReview(review.result?.findings ?? [], verifiedFacts);
  const applicable = findings.filter((f) => f.status !== "not_applicable");
  const passed = findings.filter((f) => f.status === "present").length;
  const percent = applicable.length ? Math.round((passed * 100) / applicable.length) : 0;
  const outdated = !!review.result && review.result.reviewSchema !== 2;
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
  if (mode === "document" && !file) return null;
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
                Send selected report extracts to Groq for advisory review · أوافق على إرسال مقتطفات
                من التقرير للمراجعة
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
            {review.result && (
              <>
                <div
                  id={"review-details-" + projectId + "-" + kind}
                  className="report-review-explainer"
                >
                  <strong>Review ready · المراجعة جاهزة</strong>
                  <p>
                    هاي ملاحظات استرشادية، مش علامة أو موافقة من المشرف. افتحي أي بند تحت لتشوفي
                    الدليل والاقتراح؛ البنود غير المؤكدة بدها مراجعة يدوية.
                  </p>
                  <div className="report-review-counts">
                    <span>
                      {findings.filter((f) => f.status === "present").length} Evidence
                      found
                    </span>
                    <span>
                      {findings.filter((f) => f.status === "partial").length} Needs
                      improvement
                    </span>
                    <span>{findings.filter(f => f.status === "missing").length} Missing · ناقص</span>
                    <span>
                      {
                        findings.filter(
                          (f) => !["present", "partial", "missing", "not_applicable"].includes(f.status),
                        ).length
                      }{" "}
                      To verify
                    </span>
                  </div>
                </div>
                <details className="report-finding">
                  <summary>Review summary · ملخص المراجعة</summary>
                  <p>
                    {outdated
                      ? "هذه مراجعة قديمة. حدّثي المراجعة للتحقق من الاقتباسات والصفحات قبل اعتماد نتيجتها."
                      : verifiedFacts.length
                        ? `Evidence found: ${passed}; needs improvement: ${findings.filter(f => f.status === "partial").length}; missing: ${findings.filter(f => f.status === "missing").length}; verify manually: ${findings.filter(f => f.status === "needs_manual_check").length}. Current editor checks take precedence over the saved AI suggestions.`
                        : review.result.summary}
                  </p>
                </details>
                <p>{review.result.coverage}</p>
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
                      {f.evidence && <blockquote>{readableReviewEvidence(f.criterionId, f.evidence)}</blockquote>}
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
            <aside className="report-review-score" aria-label="Report requirement compliance">
              <h3>Requirement review</h3>
              <div
                className="report-score-ring"
                style={{ background: `conic-gradient(#617950 ${percent}%,#e5eadf 0)` }}
              >
                <strong>{percent}%</strong>
              </div>
              <p>Criteria with supporting evidence · بنود لها دليل</p>
              <small>
                {passed} / {applicable.length} applicable criteria. Advisory, not a grade.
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
              {outdated && (
                <p role="status">Older review — update before relying on the percentage.</p>
              )}
              <p>البنود غير المحسومة ليست أخطاء مؤكدة، ولا تُحسب مستوفاة بدون دليل.</p>
            </aside>
          )}
        </div>
      )}
    </section>
  );
}
