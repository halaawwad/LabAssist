import { ReportConflictPanel } from "../../../../shared/reports/ReportConflictPanel";
import { SavedProjectDrafts } from "./SavedProjectDrafts";
import { ReportImportPanel } from "../../../../shared/reports/ReportImportPanel";
import { SourceReportPanel } from "../../../../shared/reports/SourceReportPanel";
import { webClient } from "../../../../shared/auth/web-session";
import { COVER, coverYear } from "../../../../shared/reports/cover-layout";
import { projectMarkUrl } from "../../../../shared/reports/project-mark";
import { ReportHistoryDialog } from "./ReportHistoryDialog";
import { DocumentReviewPanel } from "./DocumentReviewPanel";
import { resolveReportFinding } from "../../../../shared/learning-hub/review-location";
import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  Image as ImageIcon,
  List,
  Plus,
  Save,
  Send,
  Table2,
  Trash2,
  Type,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  checkFinal,
  disclaimerText,
  reportFolio,
  useReports,
  type ReportBlock,
} from "@/lib/reports";
import background from "@/assets/report-page-background.jpg";
const guidance: Record<string, string> = {
  nomenclature:
    "Define symbols and units. Order Roman letters, Greek letters, subscripts and superscripts as described in the Word form.",
  acknowledgment: "Acknowledge people, companies or scholarships that contributed to your project.",
  abstract:
    "Summarize what was done, how it was done and the results. Maximum one PDF page; no citations to references, figures, tables or chapters.",
  introduction: "Background, objectives, significance and organization of the report.",
  background: "Relevant theory, earlier work, citations and the gap your work addresses.",
  methodology:
    "Reproducible methods, standards and specifications, design alternatives, constraints and safety precautions. Discuss applicable economic, environmental, social, political, ethical, health/safety, manufacturability and sustainability constraints. Tailor this chapter to your engineering program.",
  results:
    "Relevant data, units, analysis, measurement errors and evidence supporting your conclusions.",
  discussion: "Interpret and compare the results, limitations, contributions and implications.",
  conclusions:
    "Summarize important findings, practical recommendations, future work and open problems.",
  references:
    "Use your program's accepted reference style. The supplied Word form describes APA examples and also permits a numeric style; agree the choice with your supervisor.",
  abbreviations:
    "Define the abbreviations you use. Write one abbreviation and its meaning per line.",
  appendices:
    "Supporting calculations, raw data or derivations that do not belong in the main chapters.",
};
export function FinalReportEditor() {
  const {
    meta,
    setMeta,
    sections,
    setSections,
    saveFinal,
    resetFinal,
    finalSavedAt,
    finalEditable,
    finalLoading,
    finalSaving,
    finalError,
    finalConflict,
    resolveFinalConflict,
    finalLive,
    finalProjectId,
    finalArchived,
    finalCanSubmit,
    finalSubmissionPending,
    submitFinal,
    finalHistory,
    finalFeedback,
    restoreFinal,
  } = useReports();
  const [selected, setSelected] = useState("cover"),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [pdfUrl, setPdfUrl] = useState<string | null>(null),
    [showPreview, setShowPreview] = useState(false),
    [positions, setPositions] = useState<Record<string, number> | null>(null),
    [abstractPages, setAbstractPages] = useState<number | null>(null),
    [exportResult, setExportResult] = useState("");
  const [aiReviewOpen, setAiReviewOpen] = useState(false),
    [convertAfterUpload, setConvertAfterUpload] = useState(false);
  const showSource = false;
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const imageInput = useRef<HTMLInputElement>(null);
  const [reviewTarget, setReviewTarget] = useState<ReturnType<typeof resolveReportFinding>>(null);
  useEffect(() => {
    if (!reviewTarget || selected !== reviewTarget.sectionId) return;
    const timer = window.setTimeout(() => {
      const target = reviewTarget.blockId
        ? Array.from(document.querySelectorAll<HTMLElement>("[data-review-block]")).find(
            (node) => node.dataset["reviewBlock"] === reviewTarget.blockId,
          )
        : document.querySelector<HTMLElement>("[data-review-section]");
      if (!target) return;
      target.scrollIntoView({ behavior: "smooth", block: "center" });
      target.setAttribute("data-review-highlight", "true");
      const input = target.querySelector<HTMLTextAreaElement>("textarea");
      if (
        input &&
        reviewTarget.quote &&
        reviewTarget.offset !== undefined &&
        input.value.slice(reviewTarget.offset, reviewTarget.offset + reviewTarget.quote.length) ===
          reviewTarget.quote
      ) {
        input.focus({ preventScroll: true });
        input.setSelectionRange(
          reviewTarget.offset,
          reviewTarget.offset + reviewTarget.quote.length,
        );
      }
      window.setTimeout(() => {
        target.removeAttribute("data-review-highlight");
        if (
          input &&
          reviewTarget.quote &&
          reviewTarget.offset !== undefined &&
          input.selectionStart === reviewTarget.offset &&
          input.selectionEnd === reviewTarget.offset + reviewTarget.quote.length
        ) {
          input.setSelectionRange(input.selectionEnd, input.selectionEnd);
        }
      }, 4000);
      setReviewTarget(null);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [reviewTarget, selected]);
  const section = sections.find((s) => s.id === selected),
    checks = checkFinal(meta, sections),
    required = sections.filter((s) => !s.optional && s.id !== "disclaimer"),
    started = required.filter((s) => s.blocks.some((b) => b.text.trim())).length,
    allBlocks = sections.flatMap((s) => s.blocks),
    figures = allBlocks.filter((b) => b.kind === "image"),
    tables = allBlocks.filter((b) => b.kind === "table");
  useEffect(
    () => () => {
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    },
    [pdfUrl],
  );
  useEffect(() => {
    setPositions(null);
    setAbstractPages(null);
    setExportResult("");
  }, [meta, sections]);
  const updateBlock = (id: string, change: Partial<ReportBlock>) =>
    setSections((list) =>
      list.map((s) =>
        s.id === selected
          ? { ...s, blocks: s.blocks.map((b) => (b.id === id ? { ...b, ...change } : b)) }
          : s,
      ),
    );
  const addBlock = (kind: ReportBlock["kind"], text = "", url?: string) => {
    if (!section) return;
    setSections((list) =>
      list.map((s) =>
        s.id === selected
          ? {
              ...s,
              blocks: [
                ...s.blocks,
                {
                  id: crypto.randomUUID(),
                  kind,
                  text,
                  ...(url ? { url } : {}),
                  ...(kind === "image" ? { size: "medium" as const } : {}),
                  ...(kind === "table"
                    ? {
                        rows: [
                          ["Column 1", "Column 2"],
                          ["", ""],
                          ["", ""],
                        ],
                      }
                    : {}),
                },
              ],
            }
          : s,
      ),
    );
  };
  const move = (id: string, direction: number) =>
    setSections((list) =>
      list.map((s) => {
        if (s.id !== selected) return s;
        const blocks = [...s.blocks],
          i = blocks.findIndex((b) => b.id === id),
          target = i + direction;
        if (target < 0 || target >= blocks.length) return s;
        [blocks[i], blocks[target]] = [blocks[target]!, blocks[i]!];
        return { ...s, blocks };
      }),
    );
  const upload = (file: File | undefined) => {
    if (!file) return;
    if (
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      file.size > 5 * 1024 * 1024
    ) {
      setNotice("Choose a JPG, PNG or WebP under 5 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result),
        image = new window.Image();
      image.onload = () => {
        addBlock("image", "", url);
        setNotice("Image added. Write a caption so it appears correctly in the figure list.");
      };
      image.onerror = () => setNotice("This image could not be opened.");
      image.src = url;
    };
    reader.onerror = () => setNotice("Could not read this image.");
    reader.readAsDataURL(file);
  };
  const generate = async (download: boolean) => {
    if (busy) return;
    if (finalProjectId && (finalArchived || document.querySelector("[data-imported-final]"))) {
      setBusy(true);
      try {
        const file = await webClient(import.meta.env).authorizedRequest<{
          base64: string;
          name: string;
        }>("/projects/" + finalProjectId + "/report-sources/FINAL");
        const url = URL.createObjectURL(
          new Blob([Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0))], {
            type: "application/pdf",
          }),
        );
        if (download) {
          const a = document.createElement("a");
          a.href = url;
          a.download = file.name;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        } else {
          setPdfUrl(url);
          setShowPreview(true);
        }
        setNotice("Original submitted PDF · unmodified.");
      } catch {
        setNotice("Could not load the original PDF. Retry.");
      } finally {
        setBusy(false);
      }
      return;
    }
    setBusy(true);
    setNotice("Laying out pages and updating the contents, figures and tables…");
    try {
      const bufferModule = await import("pdf-buffer");
      const BrowserBuffer =
        bufferModule.Buffer ||
        (bufferModule as unknown as { default: { Buffer: typeof globalThis.Buffer } }).default
          .Buffer;
      globalThis.Buffer = BrowserBuffer as unknown as typeof globalThis.Buffer;
      const { buildReportPdf } = await import("@/lib/reportPdf");
      const result = await buildReportPdf(meta, sections);
      setPositions(result.positions);
      setAbstractPages(result.abstractPages);
      setExportResult(
        result.abstractPages > 1
          ? `Abstract spans ${result.abstractPages} pages. Shorten it to meet the one-page limit.`
          : "PDF page numbers and indexes updated.",
      );
      const url = URL.createObjectURL(result.blob);
      setPdfUrl(url);
      if (download) {
        const link = document.createElement("a");
        link.href = url;
        link.download = `${(meta.title || "Graduation-Project").replace(/[^\p{L}\p{N}_-]+/gu, "-")}-final-report.pdf`;
        link.click();
      } else setShowPreview(true);
      setNotice(
        result.abstractPages > 1
          ? `PDF generated, but the Abstract is ${result.abstractPages} pages; the Word form limits it to one page.`
          : "PDF generated with updated indexes. Review the checklist before final submission.",
      );
    } catch (error) {
      setNotice(
        `Could not generate the PDF: ${error instanceof Error ? error.message : "please try again"}`,
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="final-report-workspace">
      {finalConflict && (
        <ReportConflictPanel
          key={finalConflict.latest.revision}
          conflict={finalConflict}
          onResolve={resolveFinalConflict}
          busy={finalSaving}
        />
      )}
      <div className="final-report-banner">
        <span>
          <CheckCircle2 size={15} />
          Final Report · {finalEditable ? "Open for editing" : "Read only"}
        </span>
        <p>
          {finalError ||
            (finalLive
              ? "Drafts are saved to your project. Your supervisor controls editing access."
              : "This local version is always open.")}
        </p>
        <div>
          <Button
            variant="secondary"
            size="sm"
            disabled={!finalEditable || finalSaving}
            onClick={async () => {
              if (await saveFinal())
                setNotice(
                  finalLive
                    ? "Final report draft saved to the project."
                    : "Final report draft saved on this device.",
                );
            }}
          >
            <Save size={13} />
            Save Draft
          </Button>
          {finalLive && (
            <Button variant="secondary" size="sm" onClick={() => setAiReviewOpen(true)}>
              AI report review
            </Button>
          )}
          {finalLive && finalProjectId && (
            <DocumentReviewPanel
              projectId={finalProjectId}
              kind="FINAL"
              locate={(finding) => {
                const location = resolveReportFinding(finding, sections);
                return location
                  ? `Section: ${location.sectionTitle}${location.paragraph ? ` · Paragraph ${location.paragraph}` : ""}`
                  : null;
              }}
              onNavigate={(finding) => {
                const location = resolveReportFinding(finding, sections);
                if (location) {
                  setSelected(location.sectionId);
                  setReviewTarget(location);
                }
              }}
            />
          )}
          {finalProjectId && (
            <SavedProjectDrafts
              projectId={finalProjectId}
              kind="FINAL"
              disabled={!finalEditable || finalSaving}
              saveCurrent={saveFinal}
              reset={resetFinal}
              restore={restoreFinal}
            />
          )}
          {finalLive && (
            <ReportHistoryDialog
              load={finalHistory}
              restore={restoreFinal}
              canRestore={finalEditable}
              onRestored={() => {
                setNotice("Earlier version restored as a new project draft.");
                setShowPreview(false);
                setPdfUrl(null);
                window.dispatchEvent(
                  new CustomEvent("labassist-report-restored", {
                    detail: { projectId: finalProjectId, kind: "FINAL" },
                  }),
                );
              }}
            />
          )}
          {finalLive && (
            <Button
              size="sm"
              disabled={!finalCanSubmit || finalSaving || busy}
              onClick={() => setConfirmSubmit(true)}
            >
              <Send size={13} />
              {finalSubmissionPending ? "Retry submission" : "Submit report"}
            </Button>
          )}
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => generate(false)}>
            <Eye size={13} />
            Preview PDF
          </Button>
          <Button size="sm" disabled={busy} onClick={() => generate(true)}>
            <Download size={13} />
            {busy ? "Preparing…" : "Export PDF"}
          </Button>
        </div>
      </div>
      {notice && (
        <p role="status" className="reports-notice">
          {notice}
        </p>
      )}
      {!!finalFeedback.length && (
        <section className="reports-notice" aria-label="Supervisor feedback">
          <h3>Supervisor feedback</h3>
          {finalFeedback.map((item) => (
            <p key={item.id}>
              <strong>{item.name}</strong> · {new Date(item.createdAt).toLocaleString()}
              <br />
              {item.body}
            </p>
          ))}
        </section>
      )}
      <Dialog open={confirmSubmit} onOpenChange={setConfirmSubmit}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Submit final report?</DialogTitle>
            <DialogDescription>
              The current project draft will be saved and submitted as an immutable version. Only
              your supervisor can reopen it for editing.
            </DialogDescription>
          </DialogHeader>
          <Button
            disabled={finalSaving}
            onClick={async () => {
              if (await submitFinal()) {
                setConfirmSubmit(false);
                setNotice("Final report submitted to the project.");
              }
            }}
          >
            Confirm submission
          </Button>
        </DialogContent>
      </Dialog>
      {finalLive && finalProjectId && (
        <ReportImportPanel
          client={webClient(import.meta.env)}
          projectId={finalProjectId}
          kind="FINAL"
          archived={finalArchived}
          onSaved={() => {
            setConvertAfterUpload(true);
          }}
          showSections={false}
        />
      )}
      {finalLive && finalProjectId && (
        <SourceReportPanel
          client={webClient(import.meta.env)}
          projectId={finalProjectId}
          archived={finalArchived}
          mode="document"
          nativeEditor
          autoConvert={convertAfterUpload}
          onConvertStarted={() => setConvertAfterUpload(false)}
          onSection={setSelected}
        />
      )}
      <Dialog open={aiReviewOpen} onOpenChange={setAiReviewOpen}>
        <DialogContent className="report-ai-page-dialog">
          <DialogHeader>
            <DialogTitle>Report review · مراجعة التقرير</DialogTitle>
            <DialogDescription>
              Evidence and suggestions for your saved report. Your writing stays unchanged.
            </DialogDescription>
          </DialogHeader>
          {finalProjectId && (
            <SourceReportPanel
              client={webClient(import.meta.env)}
              projectId={finalProjectId}
              archived={finalArchived}
              mode="review"
              verifiedFacts={[
                ...["cover", "disclaimer"]
                  .filter((id) => checks.find((c) => c.id === id)?.state === "missing")
                  .map((id) => ({
                    criterionId: id,
                    status: "missing" as const,
                    suggestion:
                      id === "cover"
                        ? "Complete the project title, specialization, department, supervisor, date and every student name/number in Cover details. / أكملي بيانات الغلاف؛ الحقول الفارغة لا تُعتبر مكتملة."
                        : "Set the engineering department in Cover details to generate the university disclaimer. / حدّدي القسم لتوليد إخلاء مسؤولية الجامعة.",
                  })),
                ...(abstractPages === null
                  ? [
                      {
                        criterionId: "abstract",
                        status: "needs_manual_check" as const,
                        suggestion:
                          "Content can be reviewed, but the one-page Abstract limit requires Preview PDF for the current editor version. / راجعي Preview PDF للتحقق من أن الملخص صفحة واحدة؛ وجود النص لا يثبت عدد الصفحات.",
                      },
                    ]
                  : []),
                ...(abstractPages !== null && abstractPages > 1
                  ? [
                      {
                        criterionId: "abstract",
                        status: "partial" as const,
                        suggestion: `The exported Abstract spans ${abstractPages} pages. Shorten it to one page. / الملخص المصدّر أكثر من صفحة؛ اختصريه لصفحة واحدة.`,
                      },
                    ]
                  : []),
              ]}
              onSection={(id) => {
                setSelected(id);
                setAiReviewOpen(false);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
      {!showSource && (
        <div className="final-editor-layout" inert={busy}>
          <aside className="final-outline">
            <h2>
              <List size={15} />
              Report structure
            </h2>
            <button
              className={selected === "cover" ? "is-active" : ""}
              onClick={() => setSelected("cover")}
            >
              <span>Cover page</span>
              <small>Title & team details</small>
            </button>
            {sections.slice(0, 3).map((s) => (
              <button
                key={s.id}
                className={selected === s.id ? "is-active" : ""}
                onClick={() => setSelected(s.id)}
              >
                <span>{s.title}</span>
                {s.optional && <small>Optional</small>}
              </button>
            ))}
            <button
              className={selected === "indexes" ? "is-active" : ""}
              onClick={() => setSelected("indexes")}
            >
              <span>Contents, figures & tables</span>
              <small>Generated automatically</small>
            </button>
            {sections.slice(3).map((s) => (
              <button
                key={s.id}
                className={selected === s.id ? "is-active" : ""}
                onClick={() => setSelected(s.id)}
              >
                <span>
                  {s.chapter && <b>{s.chapter}.</b>}
                  {s.title}
                </span>
                {s.optional && <small>Optional</small>}
              </button>
            ))}
            <p>
              {finalSavedAt
                ? `Saved ${new Date(finalSavedAt).toLocaleTimeString("en-US", { timeZone: "Asia/Hebron", hour: "numeric", minute: "2-digit" })}`
                : "Draft kept for this session"}
            </p>
          </aside>
          <div className="final-writing-area">
            <div className="final-editor-toolbar">
              <span>
                {selected === "cover"
                  ? "Cover details"
                  : selected === "indexes"
                    ? "Automatic indexes"
                    : section?.title}
              </span>
              {section && section.id !== "disclaimer" && (
                <div>
                  <button
                    title="Add paragraph"
                    aria-label="Add paragraph"
                    onClick={() => addBlock("paragraph")}
                  >
                    <Type size={15} />
                    <span>Text</span>
                  </button>
                  <button
                    title="Add subsection"
                    aria-label="Add subsection"
                    onClick={() => addBlock("heading")}
                  >
                    <Plus size={14} />
                    <span>Heading</span>
                  </button>
                  <button
                    title="Add image"
                    aria-label="Add report image"
                    onClick={() => imageInput.current?.click()}
                  >
                    <ImageIcon size={15} />
                  </button>
                  <button
                    title="Add table"
                    aria-label="Add report table"
                    onClick={() => addBlock("table")}
                  >
                    <Table2 size={15} />
                  </button>
                </div>
              )}
              <input
                ref={imageInput}
                type="file"
                aria-label="Final report image"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(e) => {
                  upload(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </div>
            {selected === "cover" ? (
              <div className="final-cover-editor" data-review-section="true">
                <div
                  className="final-cover-mini"
                  style={{
                    backgroundImage: `url(${background})`,
                    containerType: "inline-size",
                    position: "relative",
                    padding: 0,
                    display: "block",
                    width: "100%",
                    maxWidth: COVER.width,
                    aspectRatio: "595.28/841.89",
                    color: "#111",
                    fontFamily: '"ReportTinos", "Times New Roman", serif',
                    textAlign: "left",
                  }}
                >
                  <strong
                    style={{
                      position: "absolute",
                      top: (COVER.titleTop / COVER.height) * 100 + "%",
                      left: 0,
                      width: "100%",
                      fontSize: "4.166cqw",
                      lineHeight: 1.15,
                      textAlign: "center",
                    }}
                  >
                    {meta.title || "Project title"}
                  </strong>
                  <span
                    style={{
                      position: "absolute",
                      top: (COVER.subtitleTop / COVER.height) * 100 + "%",
                      left: 0,
                      width: "100%",
                      fontSize: "2.89cqw",
                      lineHeight: 1.2,
                      textAlign: "center",
                    }}
                  >
                    Graduation Project Report
                  </span>
                  {meta.projectMark && (
                    <img
                      src={projectMarkUrl(meta.projectMark)}
                      alt="Project symbol based on the project abstract"
                      style={{
                        position: "absolute",
                        top: (COVER.markTop / COVER.height) * 100 + "%",
                        left: "47.15%",
                        width: "5.7%",
                        height: "4.04%",
                        objectFit: "contain",
                      }}
                    />
                  )}
                  <div
                    style={{
                      position: "absolute",
                      top: (COVER.peopleTop / COVER.height) * 100 + "%",
                      left: (COVER.peopleLeft / COVER.width) * 100 + "%",
                      right: "13%",
                      fontSize: "2.016cqw",
                      lineHeight: 1.5,
                    }}
                  >
                    <b style={{ fontSize: "inherit" }}>Prepared by:</b>
                    <div style={{ marginTop: "3.03cqw", paddingLeft: "2.385cqw" }}>
                      {meta.students.map((student, i) => (
                        <p
                          key={i}
                          dir="auto"
                          style={{ fontSize: "inherit", lineHeight: 1.5, margin: 0 }}
                        >
                          {student.name} <bdi>{student.number}</bdi>
                        </p>
                      ))}
                    </div>
                    <b style={{ display: "block", fontSize: "inherit", marginTop: "4.1cqw" }}>
                      Supervisor:
                    </b>
                    <p
                      style={{
                        fontSize: "inherit",
                        lineHeight: 1.5,
                        margin: "3.03cqw 0 0",
                        paddingLeft: "2.385cqw",
                      }}
                    >
                      {meta.supervisor || "Supervisor name"}
                    </p>
                  </div>
                  {meta.specialization && (
                    <p
                      style={{
                        position: "absolute",
                        top: "76%",
                        left: "14%",
                        width: "72%",
                        fontSize: "1.68cqw",
                        textAlign: "center",
                      }}
                    >
                      Presented in partial fulfilment of the requirements for Bachelor degree in{" "}
                      {meta.specialization}.
                    </p>
                  )}
                  <b
                    style={{
                      position: "absolute",
                      top: (COVER.yearTop / COVER.height) * 100 + "%",
                      left: 0,
                      width: "100%",
                      fontSize: "2.41cqw",
                      textAlign: "center",
                    }}
                  >
                    {coverYear(meta.date)}
                  </b>
                </div>
                <div className="report-cover-fields" inert={!finalEditable}>
                  <label htmlFor="final-project-title">
                    Project title
                    <input
                      id="final-project-title"
                      value={meta.title}
                      maxLength={160}
                      onChange={(e) => setMeta({ ...meta, title: e.target.value })}
                    />
                  </label>
                  <div>
                    <label htmlFor="final-specialization">
                      Specialization
                      <input
                        id="final-specialization"
                        value={meta.specialization}
                        maxLength={100}
                        onChange={(e) => setMeta({ ...meta, specialization: e.target.value })}
                      />
                    </label>
                    <label htmlFor="final-department">
                      Engineering department
                      <input
                        id="final-department"
                        value={meta.department}
                        maxLength={100}
                        onChange={(e) => setMeta({ ...meta, department: e.target.value })}
                      />
                    </label>
                  </div>
                  <div>
                    <label htmlFor="final-supervisor">
                      Supervisor name
                      <input
                        id="final-supervisor"
                        value={meta.supervisor}
                        maxLength={100}
                        readOnly
                        aria-readonly="true"
                      />
                    </label>
                    <label htmlFor="final-date">
                      Report date
                      <input
                        id="final-date"
                        type="date"
                        value={meta.date}
                        onChange={(e) => setMeta({ ...meta, date: e.target.value })}
                      />
                    </label>
                  </div>
                  <h3>Project students</h3>
                  <p>Students and supervisors are managed by the Department Head.</p>
                  {meta.students.map((student, index) => (
                    <div className="final-student-fields" key={student.number || index}>
                      <label htmlFor={`final-student-${index}`}>
                        Name
                        <input
                          id={`final-student-${index}`}
                          value={student.name}
                          readOnly
                          aria-readonly="true"
                        />
                      </label>
                      <label htmlFor={`final-number-${index}`}>
                        Student number
                        <input
                          id={`final-number-${index}`}
                          value={student.number}
                          readOnly
                          aria-readonly="true"
                        />
                      </label>
                    </div>
                  ))}
                  <p className="final-cover-statement">
                    Presented in partial fulfilment of the requirements for Bachelor degree in{" "}
                    {meta.specialization || "[Name of Specialization]"}.
                  </p>
                </div>
              </div>
            ) : selected === "indexes" ? (
              <div className="final-index-preview">
                <span className="final-auto-tag">Generated from your headings and captions</span>
                <h2>Table of contents</h2>
                {sections
                  .filter((s) => !s.optional || s.blocks.length)
                  .map((s) => (
                    <div key={s.id}>
                      <button onClick={() => setSelected(s.id)}>
                        {s.chapter ? `${s.chapter}. ` : ""}
                        {s.title}
                      </button>
                      <span>
                        {positions?.[s.id]
                          ? reportFolio(positions[s.id]!, positions["introduction"] || 1)
                          : "At export"}
                      </span>
                    </div>
                  ))}
                <h2>List of figures · {figures.length}</h2>
                {figures.map((b, i) => (
                  <div key={b.id}>
                    <span>
                      {i + 1}. {b.text || "Add a figure caption"}
                    </span>
                    <span>
                      {positions?.[b.id]
                        ? reportFolio(positions[b.id]!, positions["introduction"] || 1)
                        : "At export"}
                    </span>
                  </div>
                ))}
                {!figures.length && (
                  <p>Add images and captions in your chapters to build this list.</p>
                )}
                <h2>List of tables · {tables.length}</h2>
                {tables.map((b, i) => (
                  <div key={b.id}>
                    <span>
                      {i + 1}. {b.text || "Add a table caption"}
                    </span>
                    <span>
                      {positions?.[b.id]
                        ? reportFolio(positions[b.id]!, positions["introduction"] || 1)
                        : "At export"}
                    </span>
                  </div>
                ))}
                {!tables.length && <p>Add tables with captions to build this list.</p>}
                <p>
                  Cover has no page number. Front matter uses Roman numerals; the main body starts
                  at 1. Page numbers update after PDF layout.
                </p>
              </div>
            ) : (
              section && (
                <>
                  <p className="final-section-guidance">
                    {guidance[section.id] ||
                      "Write your own report content. This section is optional."}
                  </p>
                  <article
                    className="final-section-paper"
                    data-review-section="true"
                    style={{ backgroundImage: `url(${background})` }}
                  >
                    <div className="final-paper-content">
                      <h2>
                        {section.chapter ? `${section.chapter}  ` : ""}
                        {section.title.toUpperCase()}
                      </h2>
                      {section.id === "disclaimer" ? (
                        <>
                          <p className="final-disclaimer-copy">{disclaimerText(meta.department)}</p>
                          <small className="final-paper-note">
                            This statement is generated from your Word form. Set the department in
                            Cover details.
                          </small>
                        </>
                      ) : (
                        <>
                          {section.blocks.map((b, index) => (
                            <div
                              key={b.id}
                              data-review-block={b.id}
                              className={`final-block block-${b.kind}`}
                            >
                              <div className="final-block-controls">
                                <span>{b.kind}</span>
                                <button
                                  aria-label={`Move block ${index + 1} up`}
                                  disabled={index === 0}
                                  onClick={() => move(b.id, -1)}
                                >
                                  <ArrowUp size={11} />
                                </button>
                                <button
                                  aria-label={`Move block ${index + 1} down`}
                                  disabled={index === section.blocks.length - 1}
                                  onClick={() => move(b.id, 1)}
                                >
                                  <ArrowDown size={11} />
                                </button>
                                <button
                                  aria-label={`Remove block ${index + 1}`}
                                  onClick={() =>
                                    setSections((list) =>
                                      list.map((s) =>
                                        s.id === selected
                                          ? {
                                              ...s,
                                              blocks: s.blocks.filter((item) => item.id !== b.id),
                                            }
                                          : s,
                                      ),
                                    )
                                  }
                                >
                                  <Trash2 size={11} />
                                </button>
                              </div>
                              {b.kind === "paragraph" ? (
                                <textarea
                                  aria-label={`Paragraph ${index + 1}`}
                                  dir="auto"
                                  placeholder="Write your report in your own words…"
                                  value={b.text}
                                  maxLength={20000}
                                  onChange={(e) => updateBlock(b.id, { text: e.target.value })}
                                />
                              ) : b.kind === "heading" ? (
                                <label className="final-subheading">
                                  <span>
                                    {section.chapter ? `${section.chapter}.` : ""}
                                    {
                                      section.blocks
                                        .slice(0, index + 1)
                                        .filter((block) => block.kind === "heading").length
                                    }
                                  </span>
                                  <input
                                    aria-label={`Subsection heading ${index + 1}`}
                                    value={b.text}
                                    placeholder="Subsection title"
                                    maxLength={160}
                                    onChange={(e) => updateBlock(b.id, { text: e.target.value })}
                                  />
                                </label>
                              ) : b.kind === "image" ? (
                                <>
                                  <img
                                    src={b.url}
                                    alt={b.text || "Report figure"}
                                    className={`final-image-${b.size || "medium"}`}
                                  />
                                  <label className="final-caption-field">
                                    Figure {figures.findIndex((f) => f.id === b.id) + 1}
                                    <input
                                      aria-label={`Figure caption ${figures.findIndex((f) => f.id === b.id) + 1}`}
                                      value={b.text}
                                      maxLength={300}
                                      onChange={(e) => updateBlock(b.id, { text: e.target.value })}
                                      placeholder="Describe this image…"
                                    />
                                  </label>
                                  <select
                                    aria-label="Image size"
                                    value={b.size || "medium"}
                                    onChange={(e) =>
                                      updateBlock(b.id, {
                                        size: e.target.value as "small" | "medium" | "large",
                                      })
                                    }
                                  >
                                    {["small", "medium", "large"].map((size) => (
                                      <option key={size}>{size}</option>
                                    ))}
                                  </select>
                                </>
                              ) : (
                                <>
                                  <div className="final-table-scroll">
                                    <table>
                                      <tbody>
                                        {b.rows?.map((row, i) => (
                                          <tr key={i}>
                                            {row.map((cell, j) => (
                                              <td key={j}>
                                                <input
                                                  aria-label={`Table cell ${i + 1}-${j + 1}`}
                                                  value={cell}
                                                  maxLength={300}
                                                  onChange={(e) =>
                                                    updateBlock(b.id, {
                                                      rows: b.rows!.map((r, ri) =>
                                                        ri === i
                                                          ? r.map((c, ci) =>
                                                              ci === j ? e.target.value : c,
                                                            )
                                                          : r,
                                                      ),
                                                    })
                                                  }
                                                />
                                              </td>
                                            ))}
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                  <div className="final-table-actions">
                                    <button
                                      onClick={() =>
                                        updateBlock(b.id, {
                                          rows: [...b.rows!, b.rows![0]!.map(() => "")],
                                        })
                                      }
                                      disabled={b.rows!.length >= 30}
                                    >
                                      + Row
                                    </button>
                                    <button
                                      onClick={() =>
                                        updateBlock(b.id, { rows: b.rows!.map((r) => [...r, ""]) })
                                      }
                                      disabled={b.rows![0]!.length >= 6}
                                    >
                                      + Column
                                    </button>
                                    {b.rows!.length > 2 && (
                                      <button
                                        onClick={() =>
                                          updateBlock(b.id, { rows: b.rows!.slice(0, -1) })
                                        }
                                      >
                                        − Row
                                      </button>
                                    )}
                                    {b.rows![0]!.length > 2 && (
                                      <button
                                        onClick={() =>
                                          updateBlock(b.id, {
                                            rows: b.rows!.map((r) => r.slice(0, -1)),
                                          })
                                        }
                                      >
                                        − Column
                                      </button>
                                    )}
                                  </div>
                                  <label className="final-caption-field">
                                    Table {tables.findIndex((t) => t.id === b.id) + 1}
                                    <input
                                      aria-label={`Table caption ${tables.findIndex((t) => t.id === b.id) + 1}`}
                                      value={b.text}
                                      maxLength={300}
                                      onChange={(e) => updateBlock(b.id, { text: e.target.value })}
                                      placeholder="Describe this table…"
                                    />
                                  </label>
                                </>
                              )}
                            </div>
                          ))}
                          {!section.blocks.length && (
                            <div className="final-empty-section">
                              <FileText size={30} />
                              <p>Start this section with your own writing.</p>
                              <button onClick={() => addBlock("paragraph")}>
                                <Plus size={13} />
                                Add first paragraph
                              </button>
                            </div>
                          )}
                          <div className="final-inline-tools">
                            <button onClick={() => addBlock("paragraph")}>
                              <Type size={13} />
                              Text
                            </button>
                            <button onClick={() => addBlock("heading")}>
                              <Plus size={13} />
                              Heading
                            </button>
                            <button onClick={() => imageInput.current?.click()}>
                              <ImageIcon size={13} />
                              Image
                            </button>
                            <button onClick={() => addBlock("table")}>
                              <Table2 size={13} />
                              Table
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  </article>
                  <p className="final-paper-note">
                    Section editor · Long sections flow onto additional A4 pages in the PDF. Use
                    Preview PDF to see exact page breaks.
                  </p>
                </>
              )
            )}
          </div>
          <aside className="final-checklist">
            <div>
              <span className="final-review-icon">
                <CheckCircle2 size={21} />
              </span>
              <h2>Editor structure · بنية المحرر</h2>
              <p>فحوص حقول نسخة المحرر وفق نموذج الجامعة؛ ليست حكمًا على PDF الأصلي المرفوع.</p>
            </div>
            <div className="final-coverage">
              <strong>
                {started}/{required.length}
              </strong>
              <span>Required sections started</span>
            </div>
            <p className="final-review-disclosure">
              Local structure checks are separate from the advisory AI review. Finding a keyword is
              not evidence of compliance or ABET approval.
            </p>
            <div className="final-checklist-items">
              {checks.map((check) => (
                <button
                  key={check.id}
                  onClick={() => setSelected(check.section)}
                  className={`check-${check.state}`}
                >
                  <span>
                    {check.state === "present" ? (
                      <CheckCircle2 size={13} />
                    ) : check.state === "review" ? (
                      <Eye size={13} />
                    ) : (
                      <Plus size={13} />
                    )}
                  </span>
                  <div>
                    <strong>{check.title}</strong>
                    <small>
                      {check.state === "present"
                        ? "Format check passed"
                        : check.state === "review"
                          ? "Needs content review"
                          : "Missing"}
                    </small>
                    <p>{check.detail}</p>
                  </div>
                </button>
              ))}
            </div>
            {exportResult && <p className="final-review-disclosure">{exportResult}</p>}
          </aside>
        </div>
      )}
      <Dialog open={showPreview} onOpenChange={setShowPreview}>
        <DialogContent className="final-pdf-dialog">
          <DialogHeader>
            <DialogTitle>Final report PDF preview</DialogTitle>
            <DialogDescription>
              Exact A4 pages with updated contents and figure/table indexes.
            </DialogDescription>
          </DialogHeader>
          {pdfUrl && <iframe src={pdfUrl} title="Final graduation report PDF preview" />}
          {pdfUrl && (
            <a
              className="final-download-link"
              href={pdfUrl}
              download={`${meta.title || "Graduation-Project"}-final-report.pdf`}
            >
              <Download size={14} />
              Download this PDF
            </a>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
