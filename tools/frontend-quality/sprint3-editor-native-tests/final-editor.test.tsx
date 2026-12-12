import React from "react";
import { render, screen, fireEvent, waitFor, act, cleanup, within } from "@testing-library/react";
import { vi, it, expect, beforeEach, afterEach } from "vitest";
import { FinalReportEditor } from "../../../mobile/src/native/reports/FinalReportEditor";
import { sectionTemplate } from "../../../mobile/src/domain/finalReport";
const f = vi.hoisted(() => ({
  state: {} as any,
  report: {} as any,
  act: vi.fn(),
  engine: {} as any,
  store: vi.fn(),
  share: vi.fn(),
  request: vi.fn(),
  picker: vi.fn(),
  permission: vi.fn(),
  conflict: null as any,
  history: null as any,
  resolve: vi.fn(),
  finding: null as any,
  scrollToView: vi.fn(),
  scrollToOffset: vi.fn(),
}));
vi.mock("@/components/ScreenContainer", () => ({
  useScreenScroll: () => ({ scrollToView: f.scrollToView, getScrollOffset: () => 235, scrollToOffset: f.scrollToOffset }),
}));
vi.mock("../../../mobile/src/native/reports/DocumentReviewNative", () => ({
  DocumentReviewNative: ({ locate, onNavigate }: any) => f.finding ? <div><output data-testid="review-location">{locate(f.finding, false) ?? "unavailable"}</output><button onClick={() => onNavigate(f.finding, false)}>Navigate finding</button></div> : null,
}));
vi.mock("@/components", () => ({
  Button: ({ title, onPress, disabled }: any) => (
    <button disabled={disabled} onClick={onPress}>
      {title}
    </button>
  ),
  AppText: ({ children, accessibilityRole }: any) => (
    <span role={accessibilityRole}>{children}</span>
  ),
}));
vi.mock("@/components/MobileKit", () => ({
  useCopy: () => (en: string) => en,
  SheetHeader: ({ title }: any) => <h2>{title}</h2>,
  Panel: ({ children, title }: any) => (
    <section>
      {title && <h3>{title}</h3>}
      {children}
    </section>
  ),
  Field: ({ label, value, onChangeText, editable }: any) => (
    <label>
      {label}
      <input
        aria-label={label}
        value={value}
        disabled={editable === false}
        onChange={(e) => onChangeText(e.target.value)}
      />
    </label>
  ),
  Chips: ({ options, onChange, value }: any) => (
    <div>
      {options.map((o: any) => (
        <button key={o.id} aria-pressed={o.id === value} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  ),
  kit: { wrap: {}, row: {}, grow: {}, stack: {} },
}));
vi.mock("@/components/MobileInput", () => ({
  MobileInput: ({ accessibilityLabel, onChangeText, value, editable }: any) => (
    <input
      aria-label={accessibilityLabel}
      value={value}
      disabled={editable === false}
      onChange={(e) => onChangeText(e.target.value)}
    />
  ),
}));
vi.mock("@/components/TouchTarget", () => ({
  TouchTarget: ({ children, onPress, disabled, accessibilityLabel }: any) => (
    <button aria-label={accessibilityLabel} disabled={disabled} onClick={onPress}>
      {children}
    </button>
  ),
}));
vi.mock("@/components/Disclosure", () => ({
  Disclosure: ({ title, children }: any) => <section aria-label={title}>{children}</section>,
}));
vi.mock("@/components/MobileModal", () => ({
  MobileModal: ({ visible, children }: any) =>
    visible ? <div role="dialog">{children}</div> : null,
}));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: any) => <div>{children}</div>,
}));
vi.mock("@report-native-primitives", async (original) => ({
  ...(await original<any>()),
  ImageBackground: ({ children }: any) => <article>{children}</article>,
}));
vi.mock("lucide-react-native", () =>
  Object.fromEntries(
    [
      "ArrowDown",
      "ArrowUp",
      "CheckCircle2",
      "ChevronRight",
      "Eye",
      "FileText",
      "ImagePlus",
      "List",
      "Plus",
      "Table2",
      "Trash2",
      "Type",
      "X",
    ].map((name) => [name, () => null]),
  ),
);
vi.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: () => f.permission(),
  launchImageLibraryAsync: () => f.picker(),
}));
vi.mock("@/features/shared/reportLabels", () => ({ useStatusLabel: () => (s: string) => s }));
vi.mock("../../../mobile/src/native/reports/liveProjectReports", () => ({
  useLiveReportHistory: () => f.history,
  useReportEditorWorkspace: () => ({
    state: f.state,
    act: f.act,
    draftConflict: () => f.conflict,
    resolveDraftConflict: (...args: any[]) => f.resolve(...args),
  }),
}));
vi.mock("@/features/auth/client", () => ({
  authClient: { authorizedRequest: (...a: any[]) => f.request(...a) },
}));
vi.mock("../../../mobile/src/native/reports/PdfEngine", () => ({
  default: (props: any) => {
    f.engine = props;
    return null;
  },
}));
vi.mock("../../../mobile/src/native/reports/PdfDocument", () => ({
  default: ({ uri }: any) => <div>PDF {uri}</div>,
}));
vi.mock("../../../mobile/src/native/reports/pdfFiles", () => ({
  storePDF: (...a: any[]) => f.store(...a),
  sharePDF: (...a: any[]) => f.share(...a),
}));
vi.mock("../../../mobile/src/native/reports/ReportCoverPreview", () => ({
  ReportCoverPreview: () => null,
}));
vi.mock("../../../mobile/src/native/reports/ReportImportNative", () => ({
  ReportImportNative: () => null,
}));
vi.mock("../../../mobile/src/native/reports/SourceReportPanelNative", () => ({
  SourceReportPanelNative: () => null,
}));
vi.mock("../../../mobile/src/native/reports/ReportConflictNative", () => ({
  ReportConflictNative: ({ onResolve }: any) => (
    <button onClick={() => onResolve({ title: "local" })}>Resolve edit conflict</button>
  ),
}));
const click = (name: string | RegExp) =>
  fireEvent.click(screen.getAllByRole("button", { name, exact: typeof name === "string" })[0]);
const choose = (name: string) => {
  click("Report structure");
  click(name);
};
const show = () => render(<FinalReportEditor report={f.report} onClose={vi.fn()} />);
beforeEach(() => {
  f.finding = null;
  f.scrollToView.mockReset();
  f.scrollToOffset.mockReset();
  f.history = null;
  f.conflict = null;
  f.resolve.mockReset().mockResolvedValue(true);
  f.act.mockReset().mockResolvedValue(true);
  f.store.mockReset().mockResolvedValue("file:report.pdf");
  f.share.mockReset().mockResolvedValue(undefined);
  f.request.mockReset().mockResolvedValue({ base64: "cGRm", name: "original.pdf" });
  f.permission.mockReset().mockResolvedValue({ granted: true });
  f.picker.mockReset().mockResolvedValue({
    canceled: false,
    assets: [{ base64: "aA==", mimeType: "image/png", fileSize: 20 }],
  });
  f.state = {
    users: [
      { id: "n", name: "Noor Owaissi", universityNumber: "12217844" },
      { id: "h", name: "Hala Awwad", universityNumber: "12217669" },
      { id: "s", name: "Ashraf" },
    ],
    projects: [
      { id: "p", title: "CropBot", studentIds: ["n", "h"], supervisorIds: ["s"], finalOpen: true },
    ],
    tasks: [],
    reports: [],
  };
  f.report = {
    id: "p:final",
    projectId: "p",
    kind: "final",
    status: "draft",
    feedback: [],
    openedBy: [],
    versions: [],
    fields: {},
    document: {
      meta: {
        title: "CropBot",
        specialization: "Computer Engineering",
        department: "Computer Engineering",
        date: "2026-12-06",
        supervisor: "Ashraf",
        students: [
          { name: "Noor Owaissi", number: "12217844" },
          { name: "Hala Awwad", number: "12217669" },
        ],
      },
      sections: sectionTemplate.map((s) => ({ ...s, blocks: [] })),
    },
  };
});
it("navigates to a reviewed paragraph and returns to the saved review scroll position", async () => {
  f.finding = { sectionId: "introduction", quote: "Measured 5V" };
  f.report.document.sections.find((section: any) => section.id === "introduction").blocks = [{ id: "p1", kind: "paragraph", text: "Measured 5V here" }];
  show();
  expect(screen.queryByRole("button", { name: "Back to AI Review" })).toBeNull();
  expect(screen.getByTestId("review-location").textContent).toContain("Paragraph 1");
  click("Navigate finding");
  await waitFor(() => expect(f.scrollToView).toHaveBeenCalled());
  expect(screen.getByLabelText("Paragraph 1")).toBeTruthy();
  click("Back to AI Review");
  expect(f.scrollToOffset).toHaveBeenCalledWith(235);
});
it("offers a section fallback for changed text and no location for a removed section", () => {
  f.finding = { sectionId: "abstract", quote: "no longer present" };
  const view = show();
  expect(screen.getByTestId("review-location").textContent).toBe("Section: Abstract");
  click("Navigate finding");
  f.finding = { sectionId: "removed", quote: "" };
  view.rerender(<FinalReportEditor report={f.report} onClose={vi.fn()} />);
  expect(screen.getByTestId("review-location").textContent).toBe("unavailable");
  click("Navigate finding");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
it("shows only canonical project members and allows cover writing without any membership action", async () => {
  show();
  expect(screen.getByText("12217844")).toBeTruthy();
  expect(screen.getByText("12217669")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Remove student|Add student/ })).toBeNull();
  for (const [name, value] of [
    ["Project title", "New CropBot"],
    ["Specialization", "Computer Engineering"],
    ["Engineering department", "Computer Engineering"],
    ["Report date (YYYY-MM-DD)", "2026-12-07"],
  ])
    fireEvent.change(screen.getByLabelText(name), { target: { value } });
  click("Save Draft");
  await waitFor(() => expect(f.act).toHaveBeenCalled());
  expect(f.act.mock.calls[0][0]).toMatchObject({
    type: "report.save",
    autosave: false,
    document: { meta: { title: "New CropBot", students: f.report.document.meta.students } },
  });
});
it("adds paragraph/heading/table blocks, edits cells and reorders without losing content", () => {
  show();
  choose("Introduction");
  click("Add first paragraph");
  fireEvent.change(screen.getByLabelText("Paragraph 1"), { target: { value: "Bench test" } });
  click("Heading");
  fireEvent.change(screen.getByLabelText("Subsection heading 2"), { target: { value: "Setup" } });
  click("Table");
  fireEvent.change(screen.getByLabelText("Table cell 2-1"), { target: { value: "5V" } });
  fireEvent.change(screen.getByLabelText("Table caption 1"), {
    target: { value: "Measured voltage" },
  });
  click(/\+ Row/);
  click(/\+ Column/);
  expect(screen.getByLabelText("Table cell 4-3")).toBeTruthy();
  click(/− Row/);
  click(/− Column/);
  click("Move block 3 up");
  expect(screen.getByLabelText("Subsection heading 3")).toBeTruthy();
  click("Remove block 3");
  expect(screen.queryByLabelText("Subsection heading 3")).toBeNull();
});
it("generates a preview using a working save without creating a saved idea", async () => {
  show();
  click("Preview PDF");
  await waitFor(() => expect(f.engine.request).toBeTruthy());
  expect(f.act.mock.calls[0][0].autosave).toBe(true);
  await act(async () =>
    f.engine.onResult({
      type: "result",
      id: f.engine.request.id,
      data: "data:application/pdf;base64,cGRm",
      positions: { introduction: 5 },
      abstractPages: 1,
    }),
  );
  expect(f.store).toHaveBeenCalled();
  expect(await screen.findByText("PDF file:report.pdf")).toBeTruthy();
});
it("exports a generated PDF and warns about a long abstract", async () => {
  show();
  click("Export PDF");
  await waitFor(() => expect(f.engine.request).toBeTruthy());
  await act(async () =>
    f.engine.onResult({
      type: "result",
      id: f.engine.request.id,
      data: "data:application/pdf;base64,cGRm",
      positions: {},
      abstractPages: 2,
    }),
  );
  expect(f.share).toHaveBeenCalledWith("file:report.pdf");
  expect(
    screen.getByText("Abstract spans 2 pages. Shorten it to meet the one-page limit."),
  ).toBeTruthy();
});
it("keeps editor content after engine error or a failed working save", async () => {
  f.act.mockResolvedValueOnce(false);
  show();
  click("Preview PDF");
  await waitFor(() => expect(f.act).toHaveBeenCalled());
  expect(f.engine.request).toBeNull();
  click("Preview PDF");
  await waitFor(() => expect(f.engine.request).toBeTruthy());
  await act(async () =>
    f.engine.onResult({ type: "error", id: f.engine.request.id, message: "Unknown font format" }),
  );
  expect(screen.getByText("Unknown font format")).toBeTruthy();
  expect((screen.getByLabelText("Project title") as HTMLInputElement).value).toBe("CropBot");
});
it("opens archived original PDFs without rewriting them or saving drafts", async () => {
  f.state.projects[0].readOnly = true;
  show();
  expect(screen.queryByRole("button", { name: "Save Draft" })).toBeNull();
  click("Preview PDF");
  await waitFor(() => expect(f.request).toHaveBeenCalledWith("/projects/p/report-sources/FINAL"));
  expect(f.act).not.toHaveBeenCalled();
  expect(await screen.findByText("PDF file:report.pdf")).toBeTruthy();
});
it("reports source download failure and supports exporting the original", async () => {
  f.report.document.importedSourceId = "i";
  show();
  click("Export PDF");
  await waitFor(() => expect(f.share).toHaveBeenCalled());
  f.request.mockRejectedValueOnce(Error("offline"));
  click("Preview PDF");
  await screen.findByText("Could not open the original report. Retry.");
});
it("keeps historical authors read only for supervisors", () => {
  f.report.document.meta.students = [{ name: "Historical author", number: "900" }];
  render(<FinalReportEditor report={f.report} supervisor onClose={vi.fn()} />);
  expect(screen.getByText("Historical author")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Save Draft" })).toBeNull();
});
it("renders generated indexes and local requirement findings and jumps to a section", () => {
  f.report.document.sections.find((s: any) => s.id === "introduction").blocks = [
    { id: "h1", kind: "heading", text: "Setup" },
    { id: "img", kind: "image", text: "Wiring", url: "x.png", size: "small" },
    {
      id: "t1",
      kind: "table",
      text: "Voltages",
      rows: [
        ["A", "B"],
        ["1", "2"],
      ],
    },
  ];
  show();
  choose("Contents, figures & tables");
  expect(screen.getByText("1. Wiring")).toBeTruthy();
  expect(screen.getByText("1. Voltages")).toBeTruthy();
  click(/Requirement Review/);
  expect(screen.getByText(/Local structure checks are separate/)).toBeTruthy();
});
it.each([
  { granted: false },
  { granted: true, canceled: true },
  { granted: true, large: true },
  { granted: true, fail: true },
])("handles image access and validation safely %j", async (options) => {
  f.permission.mockResolvedValue({ granted: options.granted });
  if ("canceled" in options) f.picker.mockResolvedValue({ canceled: true });
  if ("large" in options)
    f.picker.mockResolvedValue({
      canceled: false,
      assets: [{ base64: "aA==", fileSize: 6 * 1024 * 1024 }],
    });
  if ("fail" in options) f.picker.mockRejectedValue(Error("picker failed"));
  show();
  choose("Introduction");
  click("Image");
  await waitFor(() => expect(f.permission).toHaveBeenCalled());
  expect(f.act).not.toHaveBeenCalled();
});
it("adds an image with caption and selectable size, then saves the exact report document", async () => {
  show();
  choose("Introduction");
  click("Image");
  await screen.findByLabelText("Figure caption 1");
  fireEvent.change(screen.getByLabelText("Figure caption 1"), {
    target: { value: "Circuit wiring" },
  });
  click("Small");
  click("Large");
  click("Medium");
  click("Save Draft");
  await waitFor(() => expect(f.act).toHaveBeenCalled());
  expect(
    f.act.mock.calls[0][0].document.sections.find((s: any) => s.id === "introduction").blocks[0],
  ).toMatchObject({
    kind: "image",
    text: "Circuit wiring",
    size: "medium",
    url: "data:image/png;base64,aA==",
  });
});
it.each([
  { base64: undefined, mimeType: "image/png" },
  { base64: "aA==", mimeType: "application/exe" },
])("rejects unreadable or unsupported image content %j", async (asset) => {
  f.picker.mockResolvedValue({ canceled: false, assets: [asset] });
  show();
  choose("Introduction");
  click("Image");
  await waitFor(() => expect(f.picker).toHaveBeenCalled());
  expect(f.act).not.toHaveBeenCalled();
});
it("requires explicit PDF preview confirmation before submission and preserves an unconfirmed request", async () => {
  show();
  click("Review before submitting");
  await waitFor(() => expect(f.engine.request).toBeTruthy());
  await act(async () => f.engine.onResult({ type: "ready" }));
  await act(async () =>
    f.engine.onResult({
      type: "result",
      id: "outdated",
      data: "ignored",
      positions: {},
      abstractPages: 1,
    }),
  );
  expect(f.store).not.toHaveBeenCalled();
  await act(async () =>
    f.engine.onResult({
      type: "result",
      id: f.engine.request.id,
      data: "data:application/pdf;base64,cGRm",
      positions: {},
      abstractPages: 1,
    }),
  );
  expect(screen.getByRole("button", { name: "Confirm submission" })).toBeTruthy();
  f.act.mockResolvedValueOnce(false);
  click("Confirm submission");
  await waitFor(() => expect(f.act).toHaveBeenCalledTimes(2));
  expect(screen.getByRole("dialog")).toBeTruthy();
  click("Confirm submission");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});
it("keeps all submitted supervisor feedback visible and scopes a new review to the current section", async () => {
  f.report.feedback = [
    {
      id: "f1",
      authorId: "s",
      section: "Introduction",
      body: "First note",
      createdAt: "2026-12-05",
    },
    { id: "f2", authorId: "s", section: "", body: "Second note", createdAt: "2026-12-06" },
  ];
  f.report.history = [{ id: "submission-v1" }];
  render(<FinalReportEditor report={f.report} supervisor onClose={vi.fn()} />);
  expect(screen.getByText("First note")).toBeTruthy();
  expect(screen.getByText("Second note")).toBeTruthy();
  const feedbackInput = screen.getByLabelText("Your feedback");
  fireEvent.change(feedbackInput, { target: { value: "Include uncertainty" } });
  click("Reviewed");
  await waitFor(() => expect(f.act).toHaveBeenCalled());
  expect(f.act.mock.calls[0][0]).toMatchObject({
    type: "report.review",
    body: "Include uncertainty",
  });
});
it("migrates legacy section fields into the editor and preserves unrelated fields when saving", async () => {
  delete f.report.document;
  f.report.fields = {
    Introduction: "Legacy introduction",
    Conclusion: "Legacy conclusion",
    Other: "Keep this field",
  };
  show();
  choose("Introduction");
  expect((screen.getByLabelText("Paragraph 1") as HTMLInputElement).value).toBe(
    "Legacy introduction",
  );
  fireEvent.change(screen.getByLabelText("Paragraph 1"), {
    target: { value: "Updated introduction" },
  });
  click("Save Draft");
  await waitFor(() => expect(f.act).toHaveBeenCalled());
  expect(f.act.mock.calls[0][0].fields).toMatchObject({
    Introduction: "Updated introduction",
    Conclusion: "Legacy conclusion",
    Other: "Keep this field",
  });
});
it("preserves dirty writing on a failed navigation save and never bookmarks navigation", async () => {
  const close = vi.fn();
  render(<FinalReportEditor report={f.report} onClose={close} />);
  fireEvent.change(screen.getByLabelText("Project title"), { target: { value: "Keep my title" } });
  f.act.mockResolvedValueOnce(false);
  click("All reports");
  await waitFor(() => expect(f.act).toHaveBeenCalled());
  expect(close).not.toHaveBeenCalled();
  expect(f.act.mock.calls[0][0].autosave).toBe(true);
  click("All reports");
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
});
it.each([Error("PDF storage failed"), "unavailable"])(
  "preserves the document after storing a generated PDF fails %s",
  async (failure) => {
    f.store.mockRejectedValue(failure);
    show();
    click("Preview PDF");
    await waitFor(() => expect(f.engine.request).toBeTruthy());
    await act(async () =>
      f.engine.onResult({
        type: "result",
        id: f.engine.request.id,
        data: "data:application/pdf;base64,cGRm",
        positions: {},
        abstractPages: 1,
      }),
    );
    expect(
      screen.getByText(failure instanceof Error ? failure.message : "Could not generate the PDF."),
    ).toBeTruthy();
    expect(screen.queryByText("PDF file:report.pdf")).toBeNull();
  },
);
it("uses measured page positions for front matter, headings and captions and clears them after editing", async () => {
  f.report.document.sections.find((s: any) => s.id === "introduction").blocks = [
    { id: "h1", kind: "heading", text: "Setup" },
    { id: "img", kind: "image", text: "", url: "x.png", size: "large" },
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
  show();
  click("Preview PDF");
  await waitFor(() => expect(f.engine.request).toBeTruthy());
  await act(async () =>
    f.engine.onResult({
      type: "result",
      id: f.engine.request.id,
      data: "data:application/pdf;base64,cGRm",
      positions: { abstract: 3, introduction: 5, h1: 6, img: 6, table: 7 },
      abstractPages: 1,
    }),
  );
  click("Close PDF preview");
  choose("Contents, figures & tables");
  expect(screen.getAllByText("1. Add a caption")).toHaveLength(2);
  choose("Introduction");
  fireEvent.change(screen.getByLabelText("Subsection heading 1"), {
    target: { value: "Revised setup" },
  });
  choose("Contents, figures & tables");
  expect(screen.getAllByText("At export").length).toBeGreaterThan(0);
});
it("supports clearing and removing table dimensions and shows the university disclaimer", () => {
  show();
  choose("Introduction");
  click("Table");
  fireEvent.change(screen.getByLabelText("Table cell 1-2"), { target: { value: "Voltage" } });
  click("+ Column");
  click("− Column");
  click("+ Row");
  click("− Row");
  click("Remove block 1");
  expect(screen.getByText("Start this section with your own writing.")).toBeTruthy();
  choose("Disclaimer");
  expect(screen.getByText(/This statement is generated from/)).toBeTruthy();
  click("Requirement Review · 0/10");
  click("Close report panel");
});
it("reopens a submitted version only through the supervisor action", async () => {
  render(<FinalReportEditor report={f.report} supervisor onClose={vi.fn()} />);
  click("Reopen for this team");
  await waitFor(() => expect(f.act).toHaveBeenCalledWith({ type: "report.reopen", id: "p:final" }));
});

it.each([true, false])(
  "starts an empty idea only after confirmation and successful workspace replacement: %s",
  async (ok) => {
    f.history = { restore: vi.fn() };
    f.act.mockResolvedValue(ok);
    show();
    click(/^Start new ·/);
    click(/^Start new without/);
    await waitFor(() => expect(f.act).toHaveBeenCalled());
    const action = f.act.mock.calls[0][0];
    expect(action.startNew).toBe(true);
    expect(action.autosave).toBeUndefined();
    expect(action.document.sections.every((s: any) => !s.blocks.length)).toBe(true);
    expect(action.document.meta.title).toBe("CropBot");
    if (!ok)
      expect(
        screen.getByText("Could not complete the draft action. Your saved work is preserved."),
      ).toBeTruthy();
  },
);

it.each([true, false])(
  "clears the dirty indicator only after conflict resolution succeeds: %s",
  async (ok) => {
    f.conflict = { latest: { revision: 2 } };
    f.resolve.mockResolvedValue(ok);
    show();
    fireEvent.change(screen.getByLabelText("Project title"), {
      target: { value: "Local edited title" },
    });
    click("Resolve edit conflict");
    await waitFor(() => expect(f.resolve).toHaveBeenCalledWith("p:final", { title: "local" }));
    if (ok) await waitFor(() => expect(screen.queryByText("Unsaved changes")).toBeNull());
    else expect(screen.getByText("Unsaved changes")).toBeTruthy();
  },
);
it("retains canonical members when older records lack university numbers or specialization", async () => {
  delete f.state.users[0].universityNumber;
  f.report.document.meta.specialization = "";
  f.report.document.savedAt = "2026-12-01T10:00:00Z";
  show();
  expect(screen.getByText(/Bachelor degree in \[Name of Specialization\]/)).toBeTruthy();
  click("Save Draft");
  await waitFor(() => expect(f.act).toHaveBeenCalled());
  expect(f.act.mock.calls[0][0].document.meta.students[0]).toEqual({
    name: "Noor Owaissi",
    number: "",
  });
});
