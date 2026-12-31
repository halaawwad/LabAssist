import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SourceReportPanel } from "../../../shared/reports/SourceReportPanel";
import { ApiError } from "../../../shared/auth/session-client";
import { attendanceCalendar } from "../../../shared/attendance/calendar";
it("does not describe an old saved review as current verified evidence", async () => {
  const client = fixture("SUPERVISOR");
  client.authorizedRequest.mockImplementation(async path => path.endsWith("/FINAL") ? file : ({ status: "SUCCEEDED", result: {summary: "Old review", coverage: "Old pipeline", findings: []}} as any));
  render(<SourceReportPanel client={client as any} projectId="p" archived />);
  const summary = await screen.findByRole("complementary", {name: "Report evidence summary"});
  expect(summary).toHaveTextContent("المراجعة القديمة لا تمثل تحققًا حاليًا");
  expect(summary).not.toHaveTextContent("تُربط مقتطفات النص");
});
it.each(["FINAL", "PRESENTATION"] as const)("explains the basis of %s evidence without presenting a compliance score", async kind => {
  const client = fixture("SUPERVISOR");
  client.authorizedRequest.mockImplementation(async path => path.endsWith("/" + kind) ? file : ({
    status: "SUCCEEDED", result: {
      reviewSchema: 2, pipelineVersion: "report-evidence-grounded-v8", projectMatch: {version: "project-match-v2", status: "aligned"},
      summary: "Evidence-scoped review", coverage: "Selected extracts only",
      findings: [{criterionId: "results", requirement: "Results evidence", status: "needs_manual_check", evidence: "", suggestion: "Inspect the original results"}],
    },
  } as any));
  render(<SourceReportPanel client={client as any} projectId="p" kind={kind} archived />);
  const summary = await screen.findByRole("complementary", { name: "Report evidence summary" });
  expect(summary).toHaveTextContent("Evidence review, not a grade");
  expect(summary).toHaveTextContent("To verify");
  expect(summary.textContent).not.toMatch(/\d+%/);
  fireEvent.click(screen.getByText("Review basis · أساس المراجعة"));
  expect(summary).toHaveTextContent("هذه النتيجة لا تؤكد بنود قائمة المشرف تلقائيًا");
  expect(client.authorizedRequest.mock.calls.every(call => !call[0].endsWith("/checklist"))).toBe(true);
});
const file = {
  name: "Original.pdf",
  mime: "application/pdf",
  base64: btoa("%PDF-demo"),
  pages: 50,
  sha256: "hash",
};
function fixture(role = "STUDENT") {
  return {
    account: { id: "a", role },
    authorizedRequest: vi.fn(async (path: string) => (path.endsWith("/FINAL") ? file : {})),
  };
}
beforeEach(() => {
  vi.stubGlobal(
    "URL",
    Object.assign(URL, { createObjectURL: vi.fn(() => "blob:original"), revokeObjectURL: vi.fn() }),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it("treats an unregistered source as optional and reports a missing registered source", async () => {
  const client = fixture();
  const changed = vi.fn();
  client.authorizedRequest.mockImplementation(async (path) => path.endsWith("/FINAL") ? { available: false } as any : {} as any);
  const view = render(<SourceReportPanel client={client as any} projectId="p" mode="document" onSourceChange={changed} />);
  await waitFor(() => expect(changed).toHaveBeenCalledWith(false));
  expect(screen.queryByText(/original report is missing/i)).toBeNull();
  view.rerender(<SourceReportPanel client={client as any} projectId="p" mode="document" archived onSourceChange={changed} />);
  await waitFor(() => expect(changed.mock.calls.length).toBeGreaterThan(1));
  expect(screen.queryByRole("alert")).toBeNull();
  view.unmount();
  client.authorizedRequest.mockImplementation(async (path) => { if (path.endsWith("/FINAL")) throw new ApiError(404); return {} as any; });
  render(<SourceReportPanel client={client as any} projectId="p" mode="document" />);
  expect(await screen.findByText("The registered original report is missing.")).toBeTruthy();
});
it("shows the immutable original and releases its browser URL", async () => {
  const client = fixture();
  const r = render(<SourceReportPanel client={client as any} projectId="p" archived />);
  expect(await screen.findByTitle("Original submitted report PDF")).toHaveAttribute(
    "src",
    "blob:original#view=Fit&toolbar=0&navpanes=0",
  );
  expect(screen.getByRole("link", { name: "Download original PDF" })).toHaveAttribute(
    "download",
    "Original.pdf",
  );
  r.unmount();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:original");
});
it("requires explicit consent before sending uploaded draft extracts", async () => {
  const client = fixture();
  render(<SourceReportPanel client={client as any} projectId="p" />);
  await screen.findByTitle("Original submitted report PDF");
  expect(screen.getByRole("button")).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox"));
  expect(screen.getByRole("button")).not.toBeDisabled();
});
it("shows saved advisory findings to supervisors with no review-request control", async () => {
  const client = fixture("SUPERVISOR");
  client.authorizedRequest.mockImplementation(async (path) =>
    path.endsWith("/FINAL")
      ? file
      : ({
          status: "SUCCEEDED",
          result: {
            projectMatch: {
              version: "project-match-v2",
              status: "aligned",
              projectName: "CropBot",
              reviewScope: "project",
            },
            reviewSchema: 2,
            pipelineVersion: "report-evidence-grounded-v8",
            summary: "Saved review",
            coverage: "Extracts only",
            findings: [
              {
                criterionId: "abstract",
                requirement: "One page",
                status: "partial",
                evidence: "Verbatim",
                suggestion: "Add results",
              },
              {
                criterionId: "references",
                requirement: "References",
                status: "other",
                evidence: "",
                suggestion: "Check",
              },
            ],
          },
        } as any),
  );
  render(<SourceReportPanel client={client as any} projectId="p" archived />);
  expect(await screen.findByText("Saved review")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByText("Verbatim")).toBeTruthy();
});
it("preserves text while requesting a real review, then opens the indicated section", async () => {
  const client = fixture();
  const onSection = vi.fn();
  client.authorizedRequest.mockImplementation(async (path, method) =>
    method === "POST"
      ? ({
          status: "SUCCEEDED",
          result: {
            projectMatch: {
              version: "project-match-v2",
              status: "aligned",
              projectName: "CropBot",
              reviewScope: "project",
            },
            reviewSchema: 2,
            pipelineVersion: "report-evidence-grounded-v8",
            summary: "New review",
            coverage: "Extracts",
            findings: [
              {
                criterionId: "constraints",
                requirement: "Constraints",
                status: "partial",
                evidence: "",
                suggestion: "Explain trade-offs",
              },
            ],
          },
        } as any)
      : path.endsWith("/FINAL")
        ? file
        : ({} as any),
  );
  render(<SourceReportPanel client={client as any} projectId="p" archived />);
  await screen.findByTitle("Original submitted report PDF");
  fireEvent.click(screen.getByRole("button"));
  expect(await screen.findByText("New review")).toBeTruthy();
  expect(client.authorizedRequest).toHaveBeenCalledWith(
    "/projects/p/report-sources/review",
    "POST",
    {},
  );
  // Source snapshots stay read-only: no edit-section control is shown on archives.
  expect(screen.queryByText("Open section · افتح القسم")).toBeNull();
});
it("displays source/load and provider failures without fabricated results", async () => {
  const client = fixture();
  client.authorizedRequest.mockRejectedValue(Error("offline"));
  render(<SourceReportPanel client={client as any} projectId="p" archived />);
  expect(
    await screen.findByText("Could not load the original report. Retry by refreshing."),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("button"));
  expect(await screen.findByText(/AI review unavailable/)).toBeTruthy();
  expect(screen.queryByTitle("Original submitted report PDF")).toBeNull();
});
it("discards late source responses after changing projects", async () => {
  const client = fixture();
  let finish!: (x: any) => void;
  client.authorizedRequest.mockImplementation(async (path) =>
    path.includes("/old/") && path.endsWith("/FINAL")
      ? new Promise((r) => {
          finish = r;
        })
      : path.endsWith("/FINAL")
        ? file
        : ({} as any),
  );
  const view = render(<SourceReportPanel client={client as any} projectId="old" archived />);
  view.rerender(<SourceReportPanel client={client as any} projectId="new" archived />);
  await screen.findByTitle("Original submitted report PDF");
  await act(async () => finish({ ...file, name: "Private old file" }));
  expect(screen.queryByText(/Private old file/)).toBeNull();
});
it("keeps archived attendance limited to recorded weekdays without inventing missed attendance", () => {
  const term = {
    termId: "t",
    name: "Archive",
    startsOn: "2025-10-01",
    endsOn: "2026-01-31",
    days: [
      { day: "2026-01-05", status: "PRESENT" as const, revision: 0 },
      { day: "2026-01-06", status: "ABSENT" as const, revision: 0 },
      { day: "2026-01-09", status: "PRESENT" as const, revision: 0 },
      { day: "2025-09-30", status: "PRESENT" as const, revision: 0 },
    ],
  };
  expect(attendanceCalendar(term, "2026-12-04")).toEqual([
    { day: "2026-01-06", status: "ABSENT" },
    { day: "2026-01-05", status: "PRESENT" },
  ]);
});

it("uses a separate presentation review and download without a PDF iframe", async () => {
  const c = fixture();
  c.authorizedRequest.mockImplementation(async (path) =>
    path.endsWith("/PRESENTATION")
      ? {
          ...file,
          name: "Deck.pptx",
          mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        }
      : ({} as any),
  );
  render(<SourceReportPanel client={c as any} projectId="p" kind="PRESENTATION" />);
  await screen.findByRole("link", { name: "Download original PPTX" });
  expect(screen.queryByTitle("Original submitted report PDF")).toBeNull();
  expect(c.authorizedRequest).toHaveBeenCalledWith(
    "/projects/p/report-sources/review?kind=PRESENTATION",
  );
  expect(screen.getByRole("button")).toBeDisabled();
});
vi.mock("../../../shared/reports/PdfEditDialog", () => ({
  PdfEditDialog: ({ onClose }: any) => <button onClick={onClose}>Close PDF editor fixture</button>,
}));
it("does not turn excerpt evidence into a grade and retains evidence pages", async () => {
  const c = fixture("SUPERVISOR");
  c.authorizedRequest.mockImplementation(async (path) =>
    path.endsWith("/FINAL")
      ? file
      : ({
          status: "SUCCEEDED",
          result: {
            projectMatch: {
              version: "project-match-v2",
              status: "aligned",
              projectName: "CropBot",
              reviewScope: "project",
            },
            reviewSchema: 2,
            pipelineVersion: "report-evidence-grounded-v8",
            summary: "Checked",
            coverage: "Extracts",
            findings: [
              {
                criterionId: "cover",
                status: "present",
                requirement: "Cover",
                evidence: "Quote",
                pages: [1],
                suggestion: "OK",
              },
              {
                criterionId: "abstract",
                status: "partial",
                requirement: "Abstract",
                evidence: "Quote",
                pages: [3],
                suggestion: "Improve",
              },
              {
                criterionId: "tables",
                status: "not_applicable",
                requirement: "Tables",
                evidence: "No tables",
                suggestion: "",
              },
              {
                criterionId: "results",
                status: "needs_manual_check",
                requirement: "Results",
                evidence: "",
                suggestion: "Verify",
              },
            ],
          },
        } as any),
  );
  render(<SourceReportPanel client={c as any} projectId="p" archived />);
  await screen.findByText("Evidence review, not a grade · مراجعة أدلة وليست علامة");
  expect(screen.queryByText("33%")).toBeNull();
  expect(screen.getByText("Pages · الصفحات: 3")).toBeTruthy();
  expect(screen.getByText(/متطلبًا للمراجعة/)).toBeTruthy();
});
it("reruns an outdated review only after consent and then allows viewing the saved result", async () => {
  const c = fixture();
  const result = {
    summary: "Old review",
    coverage: "Extracts",
    findings: [
      {
        criterionId: "cover",
        status: "needs_manual_check",
        requirement: "Cover",
        evidence: "",
        suggestion: "Check",
      },
    ],
  };
  c.authorizedRequest.mockImplementation(async (path, method) =>
    path.includes("/report-sources/review")
      ? {
          status: "SUCCEEDED",
          result:
            method === "POST"
              ? {
                  ...result,
                  projectMatch: {
                    version: "project-match-v2",
                    status: "aligned",
                    projectName: "CropBot",
                    reviewScope: "project",
                  },
                  reviewSchema: 2,
                  pipelineVersion: "report-evidence-grounded-v8",
                  summary: "Verified review",
                }
              : result,
        }
      : path.endsWith("/FINAL")
        ? file
        : ({} as any),
  );
  const scroll = vi.fn();
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: scroll,
  });
  render(<SourceReportPanel client={c as any} projectId="p" />);
  const update = await screen.findByRole("button", { name: "Update review · تحديث المراجعة" });
  expect(update).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(update);
  expect(await screen.findByText("Verified review")).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox"));
  const view = screen.getByRole("button", { name: "View review details · عرض تفاصيل المراجعة" });
  expect(view).not.toBeDisabled();
  fireEvent.click(view);
  expect(scroll).toHaveBeenCalled();
});
it("opens PDF editing only for an unlocked student draft and handles its close action", async () => {
  const c = fixture();
  c.authorizedRequest.mockImplementation(async (path) =>
    path.includes("report-workspaces")
      ? path.endsWith("/window")
        ? { isOpen: true }
        : { state: "DRAFT" }
      : path.endsWith("/FINAL")
        ? file
        : ({} as any),
  );
  render(<SourceReportPanel client={c as any} projectId="p" />);
  fireEvent.click(await screen.findByRole("button", { name: "Edit PDF · تعديل الملف" }));
  fireEvent.click(await screen.findByRole("button", { name: "Close PDF editor fixture" }));
  expect(screen.queryByText("Close PDF editor fixture")).toBeNull();
});
it("keeps submitted and expired PDFs out of editable mode", async () => {
  const c = fixture();
  c.authorizedRequest.mockImplementation(async (path) =>
    path.includes("report-workspaces")
      ? path.endsWith("/window")
        ? { isOpen: true, closesAt: "2000-01-01" }
        : { state: "DRAFT" }
      : path.endsWith("/FINAL")
        ? file
        : ({} as any),
  );
  render(<SourceReportPanel client={c as any} projectId="p" />);
  await screen.findByTitle("Original submitted report PDF");
  expect(screen.queryByRole("button", { name: "Edit PDF · تعديل الملف" })).toBeNull();
});
it("refreshes the original PDF after restoring a different historical source", async () => {
  const c = fixture();
  let name = "Current.pdf";
  c.authorizedRequest.mockImplementation(async (path) =>
    path.endsWith("/FINAL") ? { ...file, name } : ({} as any),
  );
  render(<SourceReportPanel client={c as any} projectId="p" archived />);
  await screen.findByText(/Current.pdf/);
  name = "Earlier.pdf";
  act(() =>
    window.dispatchEvent(
      new CustomEvent("labassist-report-restored", { detail: { projectId: "p", kind: "FINAL" } }),
    ),
  );
  expect(await screen.findByText(/Earlier.pdf/)).toBeTruthy();
  expect(screen.queryByText(/Current.pdf/)).toBeNull();
});
vi.mock("../../../shared/reports/PdfConvertDialog", () => ({
  PdfConvertDialog: ({ onClose }: any) => (
    <button onClick={onClose}>Close conversion fixture</button>
  ),
}));
it("opens the original-editor conversion preview from an unlocked uploaded PDF", async () => {
  const c = fixture();
  c.authorizedRequest.mockImplementation(async (path) =>
    path.includes("report-workspaces")
      ? path.endsWith("/window")
        ? { isOpen: true }
        : { state: "DRAFT" }
      : path.endsWith("/FINAL")
        ? file
        : ({} as any),
  );
  render(<SourceReportPanel client={c as any} projectId="p" />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Import into report editor · نقل للمحرر الأصلي" }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Close conversion fixture" }));
  expect(screen.queryByText("Close conversion fixture")).toBeNull();
});
it("keeps all AI review content out of the original document workspace", async () => {
  const c = fixture();
  render(<SourceReportPanel client={c as any} projectId="p" mode="document" />);
  await screen.findByTitle("Original submitted report PDF");
  expect(screen.queryByText("AI advisory review · مراجعة استرشادية")).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
});
it("shows a separate reading-style review screen without repeating the PDF", async () => {
  const c = fixture("SUPERVISOR");
  c.authorizedRequest.mockImplementation(async (path) =>
    path.endsWith("/FINAL")
      ? file
      : ({
          status: "SUCCEEDED",
          result: {
            projectMatch: {
              version: "project-match-v2",
              status: "aligned",
              projectName: "CropBot",
              reviewScope: "project",
            },
            reviewSchema: 2,
            pipelineVersion: "report-evidence-grounded-v8",
            summary: "Independent review",
            coverage: "Extracts",
            findings: [
              {
                criterionId: "abstract",
                requirement: "Abstract",
                status: "present",
                evidence: "Actual quote",
                pages: [13],
                suggestion: "OK",
              },
            ],
          },
        } as any),
  );
  render(<SourceReportPanel client={c as any} projectId="p" mode="review" archived />);
  await screen.findByText("Independent review");
  expect(screen.queryByTitle("Original submitted report PDF")).toBeNull();
  expect(document.querySelector(".report-review-clean")).toBeTruthy();
  expect(screen.queryByText("Import into report editor · نقل للمحرر الأصلي")).toBeNull();
});
it("opens the original-editor import preview after a freshly uploaded PDF is ready", async () => {
  const c = fixture();
  const started = vi.fn();
  c.authorizedRequest.mockImplementation(async (path) =>
    path.includes("report-workspaces")
      ? path.endsWith("/window")
        ? { isOpen: true }
        : { state: "DRAFT" }
      : path.endsWith("/FINAL")
        ? file
        : ({} as any),
  );
  render(
    <SourceReportPanel
      client={c as any}
      projectId="p"
      mode="document"
      autoConvert
      onConvertStarted={started}
    />,
  );
  expect(await screen.findByRole("button", { name: "Close conversion fixture" })).toBeTruthy();
  expect(started).toHaveBeenCalledTimes(1);
});

it("keeps native report mode free of the PDF viewer and manual conversion button", async () => {
  const client = fixture();
  render(<SourceReportPanel client={client as any} projectId="p" mode="document" nativeEditor />);
  await waitFor(() => expect(client.authorizedRequest).toHaveBeenCalled());
  await act(async () => {});
  expect(screen.queryByTitle("Original submitted report PDF")).toBeNull();
  expect(screen.queryByRole("button", { name: /Import into report editor/ })).toBeNull();
  expect(screen.queryByRole("link", { name: "Download original PDF" })).toBeNull();
});

it("reconciles saved AI claims with known editor failures in the score and evidence", async () => {
  const client = fixture();
  client.authorizedRequest.mockImplementation(async (path: string) =>
    path.includes("/review")
      ? {
          status: "SUCCEEDED",
          result: {
            projectMatch: {
              version: "project-match-v2",
              status: "aligned",
              projectName: "CropBot",
              reviewScope: "project",
            },
            reviewSchema: 2,
            pipelineVersion: "report-evidence-grounded-v8",
            summary: "All passed",
            coverage: "Extracts",
            findings: [
              {
                criterionId: "cover",
                status: "present",
                requirement: "Complete cover",
                evidence: '[Section cover] {"title":"CropBot","department":""}',
                suggestion: "No changes",
              },
              {
                criterionId: "abstract",
                status: "present",
                requirement: "One page",
                evidence: "Abstract",
                suggestion: "No changes",
              },
            ],
          },
        }
      : file,
  );
  render(
    <SourceReportPanel
      client={client as any}
      projectId="p"
      mode="review"
      verifiedFacts={[
        { criterionId: "cover", status: "missing", suggestion: "Fill department" },
        { criterionId: "abstract", status: "partial", suggestion: "Abstract is two pages" },
      ]}
    />,
  );
  await screen.findByText("cover · Missing · ناقص");
  expect(screen.queryByText("0%")).toBeNull();
  expect(screen.getByText("Abstract is two pages")).toBeTruthy();
  expect(screen.getByText(/Department: Not provided/)).toBeTruthy();
  expect(screen.queryByText("All passed")).toBeNull();
});

it("shows provider-independent checks before any external AI request", async () => {
  const c = fixture();
  c.authorizedRequest.mockImplementation(async (path) =>
    path.endsWith("/analysis")
      ? ({
          independentChecks: [
            {
              id: "pdf-page-size",
              status: "warning",
              message: "Local page-size warning",
              pages: [4],
            },
          ],
        } as any)
      : path.endsWith("/FINAL")
        ? file
        : ({} as any),
  );
  render(<SourceReportPanel client={c as any} projectId="p" mode="review" />);
  expect(await screen.findByText(/Local page-size warning/)).toBeTruthy();
  expect(screen.getByText(/الصفحات: 4/)).toBeTruthy();
  expect(c.authorizedRequest.mock.calls.every((call) => call[1] !== "POST")).toBe(true);
});
it("separates stored local checks from model suggestions", async () => {
  const c = fixture("SUPERVISOR");
  c.authorizedRequest.mockImplementation(async (path) =>
    path.includes("/review")
      ? ({
          status: "SUCCEEDED",
          result: {
            projectMatch: {
              version: "project-match-v2",
              status: "aligned",
              projectName: "CropBot",
              reviewScope: "project",
            },
            reviewSchema: 2,
            pipelineVersion: "report-evidence-grounded-v8",
            summary: "Current review",
            coverage: "Extracts",
            findings: [],
            independentChecks: [
              { id: "pdf-page-size", status: "warning", message: "Size differs", pages: [2] },
              {
                id: "section:abstract",
                status: "detected",
                message: "Section detected",
                pages: [],
              },
              {
                id: "pagination-and-index",
                status: "needs_manual_check",
                message: "Verify pagination",
                pages: [],
              },
            ],
          },
        } as any)
      : path.endsWith("/FINAL")
        ? file
        : ({} as any),
  );
  render(<SourceReportPanel client={c as any} projectId="p" mode="review" />);
  expect(await screen.findByText("Current review")).toBeTruthy();
  expect(screen.getByText(/Size differs/)).toBeTruthy();
  expect(screen.getByText(/Section detected/)).toBeTruthy();
  expect(screen.getByText(/Verify pagination/)).toBeTruthy();
});

it("does not display a stale review percentage or counts as current results", async () => {
  const c = fixture();
  c.authorizedRequest.mockImplementation(async (path) =>
    path.includes("/review")
      ? ({
          status: "SUCCEEDED",
          result: {
            projectMatch: {
              version: "project-match-v2",
              status: "aligned",
              projectName: "CropBot",
              reviewScope: "project",
            },
            reviewSchema: 2,
            pipelineVersion: "old",
            summary: "Old",
            coverage: "Extracts",
            findings: [
              {
                criterionId: "abstract",
                status: "present",
                evidence: "Previous",
                suggestion: "Old suggestion",
              },
            ],
          },
        } as any)
      : path.endsWith("/FINAL")
        ? file
        : ({} as any),
  );
  render(<SourceReportPanel client={c as any} projectId="p" mode="review" />);
  expect(await screen.findByText(/Older review — update/)).toBeTruthy();
  expect(screen.queryByText("100%")).toBeNull();
  expect(document.querySelector(".report-review-counts")).toBeNull();
  expect(screen.queryByText(/1 \/ 1 applicable/)).toBeNull();
});

it("explains the token-per-minute limit instead of a generic provider failure", async () => {
  const c = fixture();
  const { ApiError } = await import("../../../shared/auth/session-client");
  c.authorizedRequest.mockImplementation(async (path, method) => {
    if (method === "POST") throw new ApiError(429);
    return (path.endsWith("/FINAL") ? file : {}) as any;
  });
  render(<SourceReportPanel client={c as any} projectId="p" />);
  await screen.findByTitle("Original submitted report PDF");
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button"));
  expect(await screen.findByText(/AI token limit reached/)).toBeTruthy();
});

it("uploaded report evidence is not overruled by empty editor fields", async () => {
  const c = fixture("SUPERVISOR");
  c.authorizedRequest.mockImplementation(async (path) =>
    path.includes("/review")
      ? ({
          status: "SUCCEEDED",
          result: {
            projectMatch: {
              version: "project-match-v2",
              status: "aligned",
              projectName: "CropBot",
              reviewScope: "project",
            },
            reviewSchema: 2,
            pipelineVersion: "report-evidence-grounded-v8",
            reviewSource: "uploaded_pdf",
            summary: "Original PDF review",
            coverage: "Source extracts",
            findings: [
              {
                criterionId: "disclaimer",
                status: "present",
                evidence: "University liability disclaimer",
                suggestion: "Source verified",
              },
            ],
          },
        } as any)
      : path.endsWith("/FINAL")
        ? file
        : ({} as any),
  );
  render(
    <SourceReportPanel
      client={c as any}
      projectId="p"
      mode="review"
      verifiedFacts={[
        { criterionId: "disclaimer", status: "missing", suggestion: "Set department" },
      ]}
    />,
  );
  expect(await screen.findByText("Original PDF review")).toBeTruthy();
  expect(screen.getByText("disclaimer · Evidence found · موجود")).toBeTruthy();
  expect(screen.queryByText("Set department")).toBeNull();
});

it("separates a different project report from the project assessment", async () => {
  const client = fixture("SUPERVISOR");
  client.authorizedRequest.mockImplementation(async (path) =>
    path.endsWith("/FINAL")
      ? file
      : {
          status: "SUCCEEDED",
          result: {
            reviewSchema: 2,
            pipelineVersion: "report-evidence-grounded-v8",
            findings: [],
            summary: "General checks",
            coverage: "Extracts",
            projectMatch: {
              version: "project-match-v2",
              status: "mismatch",
              projectName: "CropBot",
              reviewScope: "document_only",
              projectEvidence: "Plant detection and spraying",
              reportEvidence: "Converts images into drawings",
              message: "فحص الملف فقط",
              explanation: "الغرض مختلف",
            },
            consistencyFindings: [
              {
                firstEvidence: "The pen moves vertically",
                secondEvidence: "No pen lifting mechanism",
                explanation: "تعارض محتمل",
                suggestion: "وضحي آلية رفع القلم",
              },
            ],
          },
        },
  );
  render(<SourceReportPanel client={client as any} projectId="p" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("التقرير لا يبدو متعلقًا بمشروعك");
  expect(screen.getByText("فحص عام للملف — ليس تقييمًا للمشروع")).toBeTruthy();
  expect(screen.getByText("Converts images into drawings")).toBeTruthy();
  expect(screen.getByText("وضحي آلية رفع القلم")).toBeTruthy();
});
