import React, { useState } from "react";
import { render, screen, fireEvent, waitFor, within, cleanup } from "@testing-library/react";
import { vi, it, expect, beforeEach, afterEach } from "vitest";
import { FinalReportEditor } from "../../../frontend/student/src/components/FinalReportEditor";
const f = vi.hoisted(() => ({
  data: {} as any,
  save: vi.fn(),
  submit: vi.fn(),
  pdf: vi.fn(),
  request: vi.fn(),
  reviewFinding: {} as any,
}));
vi.mock("../../../frontend/student/src/components/DocumentReviewPanel", () => ({
  DocumentReviewPanel: ({ locate, onNavigate }: any) => <div><output data-testid="review-location">{locate(f.reviewFinding, false) ?? "unavailable"}</output><button onClick={() => onNavigate(f.reviewFinding, false)}>Navigate finding</button></div>,
}));
vi.mock("@/lib/reports", async (importOriginal) => {
  const actual = await importOriginal<any>();
  return {
    ...actual,
    useReports: () => {
      const [meta, setMeta] = useState(f.data.meta),
        [sections, setSections] = useState(f.data.sections);
      return {
        ...f.data,
        meta,
        setMeta,
        sections,
        setSections,
        saveFinal: f.save,
        submitFinal: f.submit,
      };
    },
  };
});
vi.mock("@/lib/reportPdf", () => ({ buildReportPdf: (...args: any[]) => f.pdf(...args) }));
vi.mock("pdf-buffer", async () => ({ Buffer: (await import("node:buffer")).Buffer }));
vi.mock("../../../shared/auth/web-session", () => ({
  webClient: () => ({ authorizedRequest: f.request }),
}));
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: any) => (open ? <div role="dialog">{children}</div> : null),
  DialogContent: ({ children }: any) => <div>{children}</div>,
  DialogHeader: ({ children }: any) => <header>{children}</header>,
  DialogTitle: ({ children }: any) => <h2>{children}</h2>,
  DialogDescription: ({ children }: any) => <p>{children}</p>,
}));
vi.mock("../../../shared/reports/ReportImportPanel", () => ({
  ReportImportPanel: ({ onSaved }: any) => <button onClick={onSaved}>Test import completed</button>,
}));
vi.mock("../../../shared/reports/SourceReportPanel", () => ({
  SourceReportPanel: ({ mode, onSection, onConvertStarted, verifiedFacts }: any) => (
    <section aria-label={"source-" + mode}>
      <button onClick={() => onSection("abstract")}>Review abstract section</button>
      <button onClick={onConvertStarted}>Conversion started</button>
      <output>{JSON.stringify(verifiedFacts)}</output>
    </section>
  ),
}));
const section = (id: string, blocks: any[] = [], optional = false) => ({
  id,
  title: id,
  chapter: id === "introduction" ? 1 : undefined,
  optional,
  blocks,
});
const click = (name: string | RegExp) =>
  fireEvent.click(screen.getAllByRole("button", { name })[0]);
beforeEach(() => {
  f.reviewFinding = { sectionId: "introduction", quote: "Measured 5V" };
  f.save.mockReset().mockResolvedValue(true);
  f.submit.mockReset().mockResolvedValue(true);
  f.pdf.mockReset().mockResolvedValue({
    blob: new Blob(["pdf"]),
    positions: { introduction: 5, abstract: 3, img: 6, table: 7 },
    abstractPages: 1,
  });
  f.request.mockReset().mockResolvedValue({ base64: btoa("pdf"), name: "source.pdf" });
  vi.stubGlobal(
    "URL",
    Object.assign(URL, { createObjectURL: vi.fn(() => "blob:test"), revokeObjectURL: vi.fn() }),
  );
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  f.data = {
    meta: {
      title: "CropBot",
      specialization: "Engineering",
      department: "Computer",
      supervisor: "Ashraf",
      date: "2026-12-06",
      students: [
        { name: "Noor Owaissi", number: "12217844" },
        { name: "Hala Awwad", number: "12217669" },
      ],
    },
    sections: [
      section("acknowledgment"),
      section("disclaimer"),
      section("abstract"),
      section("introduction"),
      section("appendices", [], true),
    ],
    finalEditable: true,
    finalLoading: false,
    finalSaving: false,
    finalLive: false,
    finalCanSubmit: true,
    finalFeedback: [],
    finalHistory: vi.fn(async () => ({ items: [], nextBefore: null })),
    restoreFinal: vi.fn(),
    resetFinal: vi.fn(),
  };
});
it("navigates from a saved finding to the exact paragraph and temporarily selects its quote", async () => {
  f.data.finalLive = true;
  f.data.finalProjectId = "p";
  f.data.sections[3].blocks = [{ id: "p1", kind: "paragraph", text: "Measured 5V here." }];
  const scroll = vi.fn();
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: scroll });
  render(<FinalReportEditor />);
  expect(screen.getByTestId("review-location").textContent).toBe("Section: introduction · Paragraph 1");
  click("Navigate finding");
  await waitFor(() => expect(scroll).toHaveBeenCalled());
  const paragraph = screen.getByLabelText("Paragraph 1") as HTMLTextAreaElement;
  expect(paragraph.value.slice(paragraph.selectionStart, paragraph.selectionEnd)).toBe("Measured 5V");
  expect(paragraph.closest("[data-review-highlight]")).toBeTruthy();
});
it("falls back to a section for a changed quote and refuses a removed section", async () => {
  f.data.finalLive = true;
  f.data.finalProjectId = "p";
  f.reviewFinding = { sectionId: "abstract", quote: "no longer present" };
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
  const view = render(<FinalReportEditor />);
  expect(screen.getByTestId("review-location").textContent).toBe("Section: abstract");
  click("Navigate finding");
  await waitFor(() => expect(document.querySelector("[data-review-highlight]")).toBeTruthy());
  f.reviewFinding = { sectionId: "removed", quote: "" };
  view.rerender(<FinalReportEditor />);
  expect(screen.getByTestId("review-location").textContent).toBe("unavailable");
  click("Navigate finding");
  expect(screen.getByText("Start this section with your own writing.")).toBeTruthy();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it("keeps department-managed identities read-only while allowing project cover fields", () => {
  render(<FinalReportEditor />);
  for (const id of ["final-supervisor", "final-student-0", "final-number-0"])
    expect((document.getElementById(id) as HTMLInputElement).readOnly).toBe(true);
  for (const [label, value] of [
    ["Project title", "New title"],
    ["Specialization", "Electrical"],
    ["Engineering department", "Electrical"],
    ["Report date", "2026-12-07"],
  ]) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
    expect((screen.getByLabelText(label) as HTMLInputElement).value).toBe(value);
  }
  expect(screen.queryByRole("button", { name: /Remove student|Add student/ })).toBeNull();
});
it("preserves blocks through text, heading, table, reorder and removal operations", () => {
  render(<FinalReportEditor />);
  click(/^1\.\s*introduction$/);
  click("Add first paragraph");
  fireEvent.change(screen.getByLabelText("Paragraph 1"), { target: { value: "Measured 5V" } });
  click("Add subsection");
  fireEvent.change(screen.getByLabelText("Subsection heading 2"), { target: { value: "Testing" } });
  click("Add report table");
  fireEvent.change(screen.getByLabelText("Table cell 2-1"), { target: { value: "5.0" } });
  fireEvent.change(screen.getByLabelText("Table caption 1"), { target: { value: "Voltage" } });
  click("+ Row");
  click("+ Column");
  expect(screen.getByLabelText("Table cell 4-3")).toBeTruthy();
  click("− Row");
  click("− Column");
  expect(screen.queryByLabelText("Table cell 4-3")).toBeNull();
  click("Move block 3 up");
  expect(screen.getByLabelText("Subsection heading 3")).toBeTruthy();
  click("Move block 3 up");
  click("Move block 2 down");
  click("Remove block 2");
  expect(screen.queryByLabelText("Table caption 1")).toBeNull();
});
it("supports figures, captions and sizes and derives indexes without losing chapter content", () => {
  f.data.sections[3].blocks = [
    { id: "img", kind: "image", url: "data:image/png;base64,AA", text: "" },
    {
      id: "table",
      kind: "table",
      text: "",
      rows: [
        ["A", "B"],
        ["1", "2"],
      ],
    },
  ];
  render(<FinalReportEditor />);
  click(/^1\.\s*introduction$/);
  fireEvent.change(screen.getByLabelText("Figure caption 1"), { target: { value: "Circuit" } });
  fireEvent.change(screen.getByLabelText("Image size"), { target: { value: "large" } });
  expect(screen.getByAltText("Circuit").className).toBe("final-image-large");
  click(/Contents, figures & tables/);
  expect(screen.getByText("1. Circuit")).toBeTruthy();
  expect(screen.getByText("1. Add a table caption")).toBeTruthy();
  click("abstract");
  expect(screen.getByText("Start this section with your own writing.")).toBeTruthy();
  click("disclaimer");
  expect(screen.getByText(/This statement is generated/)).toBeTruthy();
  click(/Cover page/);
  expect(screen.getByLabelText("Project title")).toBeTruthy();
});
it("saves drafts and generates a PDF with indexes and a visible preview", async () => {
  render(<FinalReportEditor />);
  click("Save Draft");
  await screen.findByText("Final report draft saved on this device.");
  click("Preview PDF");
  await screen.findByTitle("Final graduation report PDF preview");
  expect(f.pdf).toHaveBeenCalledWith(f.data.meta, f.data.sections);
  expect(screen.getByText("Download this PDF")).toBeTruthy();
});
it("reports an overlong Abstract and supports downloadable output", async () => {
  f.pdf.mockResolvedValue({ blob: new Blob(["pdf"]), positions: {}, abstractPages: 2 });
  render(<FinalReportEditor />);
  click("Export PDF");
  await screen.findByText(/PDF generated, but the Abstract is 2 pages/);
  expect(screen.getByText(/Abstract spans 2 pages/)).toBeTruthy();
});
it.each([Error("font failure"), "offline"])(
  "keeps report content after PDF failure %s",
  async (error) => {
    f.pdf.mockRejectedValue(error);
    render(<FinalReportEditor />);
    click("Preview PDF");
    await screen.findByText(/Could not generate the PDF/);
    expect((screen.getByLabelText("Project title") as HTMLInputElement).value).toBe("CropBot");
  },
);
it("requires explicit submission and preserves the editor when submission fails", async () => {
  f.data.finalLive = true;
  f.submit.mockResolvedValueOnce(false);
  render(<FinalReportEditor />);
  click("Submit report");
  expect(f.submit).not.toHaveBeenCalled();
  click("Confirm submission");
  await waitFor(() => expect(f.submit).toHaveBeenCalledTimes(1));
  expect(screen.getByRole("dialog")).toBeTruthy();
  click("Confirm submission");
  await screen.findByText("Final report submitted to the project.");
});
it("shows loading, closed access and server failures instead of allowing save", () => {
  f.data.finalEditable = false;
  f.data.finalLoading = true;
  f.data.finalError = "Conflict from server";
  render(<FinalReportEditor />);
  expect(screen.getByText("Conflict from server")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Save Draft" }) as HTMLButtonElement).disabled).toBe(
    true,
  );
});
it("preserves archived original PDFs for preview and download, and reports a source failure", async () => {
  f.data.finalProjectId = "p";
  f.data.finalArchived = true;
  f.data.finalEditable = false;
  render(<FinalReportEditor />);
  click("Preview PDF");
  await screen.findByText("Original submitted PDF · unmodified.");
  expect(f.pdf).not.toHaveBeenCalled();
  click("Export PDF");
  await waitFor(() => expect(f.request).toHaveBeenCalledTimes(2));
  f.request.mockRejectedValueOnce(Error("offline"));
  click("Preview PDF");
  await screen.findByText("Could not load the original PDF. Retry.");
});
it("shows truthful AI context for missing cover and unmeasured abstract and navigates to evidence", async () => {
  f.data.finalLive = true;
  f.data.finalProjectId = "p";
  f.data.meta.department = "";
  render(<FinalReportEditor />);
  click("AI report review");
  expect(screen.getByLabelText("source-review").textContent).toContain("needs_manual_check");
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "Review abstract section" }),
  );
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByText("Start this section with your own writing.")).toBeTruthy();
});
it("validates file type and size before adding report figures", () => {
  render(<FinalReportEditor />);
  const input = screen.getByLabelText("Final report image");
  fireEvent.change(input, { target: { files: [] } });
  fireEvent.change(input, {
    target: { files: [new File(["bad"], "x.txt", { type: "text/plain" })] },
  });
  expect(screen.getByText("Choose a JPG, PNG or WebP under 5 MB.")).toBeTruthy();
  const large = new File(["x"], "x.png", { type: "image/png" });
  Object.defineProperty(large, "size", { value: 6 * 1024 * 1024 });
  fireEvent.change(input, { target: { files: [large] } });
  expect(f.pdf).not.toHaveBeenCalled();
});
it.each(["success", "image-error", "read-error"])(
  "adds report image only when read and decode succeed (%s)",
  (mode) => {
    vi.stubGlobal(
      "FileReader",
      class {
        result = "data:image/png;base64,aA==";
        onload: any;
        onerror: any;
        readAsDataURL() {
          mode === "read-error" ? this.onerror() : this.onload();
        }
      },
    );
    vi.stubGlobal(
      "Image",
      class {
        onload: any;
        onerror: any;
        set src(_value: string) {
          mode === "image-error" ? this.onerror() : this.onload();
        }
      },
    );
    render(<FinalReportEditor />);
    click(/^1\.\s*introduction$/);
    click("Add report image");
    fireEvent.change(screen.getByLabelText("Final report image"), {
      target: { files: [new File(["png"], "circuit.png", { type: "image/png" })] },
    });
    if (mode === "success") {
      expect(
        screen.getByText(
          "Image added. Write a caption so it appears correctly in the figure list.",
        ),
      ).toBeTruthy();
      expect(screen.getByAltText("Report figure")).toBeTruthy();
      click("Image");
      click("Text");
      click("Heading");
      click("Table");
      expect(screen.getByLabelText("Table cell 1-1")).toBeTruthy();
    } else
      expect(
        screen.getByText(
          mode === "image-error" ? "This image could not be opened." : "Could not read this image.",
        ),
      ).toBeTruthy();
  },
);
it("renders all feedback and restores history with the parent refresh callback", async () => {
  f.data.finalLive = true;
  f.data.finalProjectId = "p";
  f.data.finalSavedAt = "2026-12-06T10:00:00Z";
  f.data.finalFeedback = [
    { id: "f1", name: "Ashraf", createdAt: "2026-12-06T10:00:00Z", body: "Add measured results" },
    { id: "f2", name: "Ashraf", createdAt: "2026-12-06T11:00:00Z", body: "Verify units" },
  ];
  f.data.finalHistory.mockResolvedValue({
    items: [{ id: "v1", number: 1, savedAt: "2026-12-06T10:00:00Z" }],
    nextBefore: null,
  });
  f.data.restoreFinal.mockResolvedValue(true);
  render(<FinalReportEditor />);
  expect(screen.getByLabelText("Supervisor feedback").textContent).toContain(
    "Add measured results",
  );
  expect(screen.getByLabelText("Supervisor feedback").textContent).toContain("Verify units");
  click("Version history");
  await screen.findByText(/Version 1 ·/);
  click("Restore");
  click(/Confirm restore/);
  await screen.findByText("Earlier version restored as a new project draft.");
  expect(f.data.restoreFinal).toHaveBeenCalledWith("v1");
});
it("keeps incomplete cover placeholders readable and retries a pending submission", async () => {
  f.data.meta = {
    title: "",
    specialization: "",
    department: "",
    supervisor: "",
    date: "",
    students: [{ name: "", number: "" }],
  };
  f.data.finalLive = true;
  f.data.finalSubmissionPending = true;
  render(<FinalReportEditor />);
  expect(screen.getByText(/\[Name of Specialization\]/)).toBeTruthy();
  click("Retry submission");
  click("Confirm submission");
  await screen.findByText("Final report submitted to the project.");
});
it("allows AI evidence to reflect a measured multi-page Abstract and upload conversion callbacks", async () => {
  f.data.finalLive = true;
  f.data.finalProjectId = "p";
  f.pdf.mockResolvedValue({ blob: new Blob(["pdf"]), positions: {}, abstractPages: 2 });
  render(<FinalReportEditor />);
  click("Test import completed");
  click("Conversion started");
  click("Export PDF");
  await screen.findByText(/PDF generated, but the Abstract/);
  click("AI report review");
  expect(screen.getByLabelText("source-review").textContent).toContain('"status":"partial"');
});

it("shows empty figure/table indexes without inventing content and retains the project symbol", () => {
  f.data.meta.projectMark = { kind: "agriculture", version: 1 };
  render(<FinalReportEditor />);
  expect(screen.getByAltText("Project symbol based on the project abstract")).toBeTruthy();
  click(/Contents, figures & tables/);
  expect(
    screen.getByText("Add images and captions in your chapters to build this list."),
  ).toBeTruthy();
  expect(screen.getByText("Add tables with captions to build this list.")).toBeTruthy();
});
it("uses a safe filename for an untitled report and displays measured indexes even without an introduction position", async () => {
  f.data.meta.title = "";
  f.data.sections[3].blocks = [
    { id: "img", kind: "image", url: "data:image/png;base64,aA==", text: "", size: "medium" },
    {
      id: "table",
      kind: "table",
      text: "Measured readings",
      rows: [
        ["Voltage", "5V"],
        ["Current", "1A"],
      ],
    },
  ];
  f.pdf.mockResolvedValue({
    blob: new Blob(["pdf"]),
    positions: { img: 6, table: 7, abstract: 3 },
    abstractPages: 1,
  });
  render(<FinalReportEditor />);
  click("Preview PDF");
  await screen.findByTitle("Final graduation report PDF preview");
  expect(screen.getByText("Download this PDF").getAttribute("download")).toBe(
    "Graduation-Project-final-report.pdf",
  );
  click(/Contents, figures & tables/);
  expect(screen.getByText("1. Add a figure caption")).toBeTruthy();
  expect(screen.getByText("1. Measured readings")).toBeTruthy();
});
it("reports successful project persistence only after the server confirms a draft save", async () => {
  f.data.finalLive = true;
  f.save.mockResolvedValueOnce(false);
  render(<FinalReportEditor />);
  click("Save Draft");
  await waitFor(() => expect(f.save).toHaveBeenCalled());
  expect(screen.queryByText("Final report draft saved to the project.")).toBeNull();
  click("Save Draft");
  await screen.findByText("Final report draft saved to the project.");
});
