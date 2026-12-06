import React from "react";
import { render, screen, fireEvent, waitFor, act, cleanup, within } from "@testing-library/react";
import { vi, it, expect, beforeEach, afterEach } from "vitest";
import { WeeklyReportEditor } from "../../../mobile/src/native/reports/WeeklyReportEditor";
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
  docPicker: vi.fn(),
  upload: vi.fn(),
  download: vi.fn(),
  navigate: vi.fn(),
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
  Ring: ({ children }: any) => <div>{children}</div>,
  Portrait: () => null,
  useCopy: () => (en: string) => en,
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
      "CalendarDays",
      "Download",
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
  useLiveReportHistory: () => null,
  useReportEditorWorkspace: () => ({
    state: f.state,
    act: f.act,
    draftConflict: () => f.conflict,
    resolveDraftConflict: vi.fn(),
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
  ReportConflictNative: () => null,
}));

vi.mock("@/state/WorkspaceProvider", () => ({
  useWorkspace: () => ({ state: f.state, act: f.act, actorId: "n", error: "" }),
}));
vi.mock("@/i18n", () => ({ useLanguage: () => ({ formatDateTime: (v: string) => v }) }));
vi.mock("expo-document-picker", () => ({ getDocumentAsync: () => f.docPicker() }));
vi.mock("../../../mobile/src/native/reports/attachments", () => ({
  attachmentURI: async () => "file:proof.png",
  downloadAttachment: (...a: any[]) => f.download(...a),
}));
vi.mock("../../../mobile/src/native/router", () => ({
  router: { push: (...a: any[]) => f.navigate(...a) },
}));
vi.mock("react-native-svg", () => ({
  default: ({ children }: any) => <div>{children}</div>,
  Line: () => null,
  Pattern: ({ children }: any) => <div>{children}</div>,
  Rect: () => null,
  Defs: ({ children }: any) => <div>{children}</div>,
  Circle: () => null,
}));
const click = (name: string | RegExp) =>
  fireEvent.click(screen.getAllByRole("button", { name, exact: typeof name === "string" })[0]);
const filled = () => ({
  completed: "Wired circuit",
  tasks: "Connected sensor",
  progress: "Measured voltage",
  progressPercent: "25",
  hasDelays: "false",
  delays: "",
  recovery: "",
  problems: "None",
  plan: "Test prototype",
});
const show = (extra: any = {}) =>
  render(<WeeklyReportEditor report={f.report} onSelect={f.navigate} {...extra} />);
beforeEach(() => {
  f.act.mockReset().mockResolvedValue(true);
  f.navigate.mockReset();
  f.docPicker.mockReset().mockResolvedValue({
    canceled: false,
    assets: [{ name: "evidence.png", size: 20, mimeType: "image/png", uri: "file:original.png" }],
  });
  f.upload.mockReset().mockResolvedValue({
    id: "uploaded",
    name: "evidence.png",
    mime: "image/png",
    url: "file:proof.png",
  });
  f.download.mockReset().mockResolvedValue(undefined);
  f.state = {
    users: [
      { id: "n", name: "Noor Owaissi" },
      { id: "h", name: "Hala Awwad" },
      { id: "s", name: "Ashraf" },
    ],
    projects: [{ id: "p", title: "CropBot", studentIds: ["n", "h"], supervisorIds: ["s"] }],
    tasks: [{ id: "task", projectId: "p", title: "Connected sensor", done: true }],
    reports: [],
  };
  f.report = {
    id: "p:w1",
    projectId: "p",
    week: 1,
    kind: "weekly",
    status: "draft",
    fields: filled(),
    attachments: [],
    feedback: [],
    openedBy: [],
    history: [],
  };
  f.state.reports = [f.report];
});
afterEach(cleanup);
it("previews and publishes only after confirmation, preserving revision hints", async () => {
  const version = vi.fn(() => ({ revision: 1 }));
  const live = { state: f.state, act: f.act, version, upload: f.upload };
  show({ live });
  click("Preview");
  expect(f.act).not.toHaveBeenCalled();
  click("Back to editing");
  click("Submit Report");
  click("Confirm Submission");
  await waitFor(() => expect(f.act).toHaveBeenCalled());
  expect(f.act.mock.calls[0]).toEqual([
    { type: "report.publish", id: "p:w1", fields: filled(), attachments: [] },
    { revision: 1 },
  ]);
  await screen.findByText("Report submitted. You can edit or withdraw it until supervisor review.");
});
it.each(["101", "-1", "bad"])("rejects invalid progress %s without publishing", (value) => {
  show();
  fireEvent.change(screen.getByLabelText("Project progress at week end"), { target: { value } });
  click("Preview");
  expect(screen.getByText("Progress must be between 0 and 100%.")).toBeTruthy();
  expect(f.act).not.toHaveBeenCalled();
});
it("validates required fields and conditionally requires a delay reason", () => {
  f.report.fields.completed = "";
  show();
  click("Preview");
  expect(screen.getByText(/Please complete: Completed Work/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Completed Work"), { target: { value: "Bench work" } });
  fireEvent.click(screen.getByLabelText("We experienced a delay this week"));
  click("Preview");
  expect(screen.getByText(/Please complete: Delay Reason/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Delay Reason"), { target: { value: "Late part" } });
  fireEvent.change(screen.getByLabelText("Recovery Plan"), { target: { value: "Borrowed part" } });
  click("Preview");
  expect(screen.getByRole("dialog")).toBeTruthy();
});
it.each([true, false])("only reports a saved draft after confirmed save (%s)", async (success) => {
  f.act.mockResolvedValue(success);
  show();
  fireEvent.change(screen.getByLabelText("Completed Work"), { target: { value: "Measured 5V" } });
  click("Save as Draft");
  await waitFor(() => expect(f.act).toHaveBeenCalled());
  expect(f.act.mock.calls[0][0].fields.completed).toBe("Measured 5V");
  expect(!!screen.queryByText("Draft saved. Find it under Saved Drafts.")).toBe(success);
});
it("imports completed tasks once and routes to team", () => {
  show();
  click("Import completed team tasks");
  expect((screen.getByLabelText("Tasks Completed") as HTMLInputElement).value).toBe(
    "Connected sensor",
  );
  click("View team");
  expect(f.navigate).toHaveBeenCalledWith("/native/student/team");
});
it("does not invent completed tasks", () => {
  f.state.tasks = [];
  show();
  click("Import completed team tasks");
  expect(screen.getByText(/No completed team tasks recorded yet/)).toBeTruthy();
});
it("exposes saved weeks separately and creates the next optional report only on request", async () => {
  f.report.savedAt = "2026-12-06";
  show();
  click(/Saved Drafts/);
  click("Week 1 · Saved 2026-12-06");
  expect(f.navigate).toHaveBeenCalledWith("p:w1");
  click("Start next weekly report");
  await waitFor(() =>
    expect(f.act).toHaveBeenCalledWith({ type: "weekly.create", projectId: "p", week: 2 }),
  );
  expect(f.navigate).toHaveBeenLastCalledWith("");
});
it("explains an empty saved list and derives progress when no explicit percentage exists", () => {
  delete f.report.fields.progressPercent;
  show();
  click(/Saved Drafts/);
  expect(
    screen.getByText("Saved reports will appear here when you choose Save as Draft."),
  ).toBeTruthy();
  expect((screen.getByLabelText("Project progress at week end") as HTMLInputElement).value).toBe(
    "100",
  );
});
it("keeps archived reports read only and disables creation in a previous semester", () => {
  f.state.projects[0].readOnly = true;
  show();
  expect(screen.queryByRole("button", { name: "Save as Draft" })).toBeNull();
  expect(
    (screen.getByRole("button", { name: "Start next weekly report" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
});
it("opens and cancels editing an unread submitted report, and confirms withdrawal", async () => {
  f.report.status = "submitted";
  show();
  click("Edit Submission");
  fireEvent.change(screen.getByLabelText("Completed Work"), { target: { value: "New work" } });
  click("Cancel editing");
  expect(screen.queryByLabelText("Completed Work")).toBeNull();
  click("Withdraw Submission");
  click("Keep submission");
  click("Withdraw Submission");
  click("Confirm withdrawal");
  await waitFor(() => expect(f.act).toHaveBeenCalledWith({ type: "report.withdraw", id: "p:w1" }));
});
it("denies changing an already reviewed report and shows every feedback entry", () => {
  f.report.status = "reviewed";
  f.report.openedBy = ["s"];
  f.report.feedback = [
    { id: "f1", authorId: "s", body: "First note", createdAt: "2026-12-05" },
    { id: "f2", authorId: "unknown", body: "Second note", createdAt: "2026-12-06" },
  ];
  show();
  expect(screen.queryByRole("button", { name: "Edit Submission" })).toBeNull();
  expect(screen.getByText("First note")).toBeTruthy();
  expect(screen.getByText("Second note")).toBeTruthy();
  expect(screen.getByText("Supervisor")).toBeTruthy();
});
it("shows earlier submissions without replacing the current report", () => {
  f.report.history = [
    { id: "h1", submittedAt: "2026-12-01", fields: { completed: "Earlier work" } },
    { id: "h2", submittedAt: "2026-12-06", fields: filled() },
  ];
  show();
  click(/Previous submissions/);
  expect(screen.getByText("Earlier work")).toBeTruthy();
  expect((screen.getByLabelText("Completed Work") as HTMLInputElement).value).toBe("Wired circuit");
});
it.each(["large", "badtype", "cancel", "failed"])(
  "validates attachment selection %s",
  async (mode) => {
    if (mode === "large")
      f.docPicker.mockResolvedValue({
        canceled: false,
        assets: [{ size: 6 * 1024 * 1024, mimeType: "image/png" }],
      });
    if (mode === "badtype")
      f.docPicker.mockResolvedValue({ canceled: false, assets: [{ mimeType: "application/exe" }] });
    if (mode === "cancel") f.docPicker.mockResolvedValue({ canceled: true });
    if (mode === "failed") f.docPicker.mockRejectedValue(Error("picker"));
    show();
    click("Attach evidence");
    await waitFor(() => expect(f.docPicker).toHaveBeenCalled());
    if (mode === "large" || mode === "badtype")
      await screen.findByText("Choose a JPG, PNG, WebP, PDF or text file under 5 MB.");
    if (mode === "failed") await screen.findByText("Could not read this attachment.");
    expect(f.act).not.toHaveBeenCalled();
  },
);
it("uploads live evidence and removes it from the current editor without saving a new draft", async () => {
  show({
    live: { state: f.state, act: f.act, version: () => ({ revision: 1 }), upload: f.upload },
  });
  click("Attach evidence");
  await screen.findByText("evidence.png");
  click("Remove evidence.png");
  expect(screen.queryByText("evidence.png")).toBeNull();
  expect(f.act).not.toHaveBeenCalled();
});

it("blocks edits when the supervisor opens the report during confirmation", async () => {
  f.report.status = "submitted";
  const view = show();
  click("Edit Submission");
  click("Review Changes");
  f.report.openedBy = ["s"];
  view.rerender(<WeeklyReportEditor report={f.report} onSelect={f.navigate} />);
  click("Confirm Changes");
  await screen.findByText("This report has been opened for review and can no longer be edited.");
  expect(f.act).not.toHaveBeenCalled();
});
it("keeps the confirmation and entered work when publish fails", async () => {
  f.act.mockResolvedValue(false);
  show();
  click("Submit Report");
  click("Confirm Submission");
  await waitFor(() => expect(f.act).toHaveBeenCalled());
  expect(screen.getByRole("button", { name: "Confirm Submission" })).toBeTruthy();
  click("Back to editing");
  expect((screen.getByLabelText("Completed Work") as HTMLInputElement).value).toBe("Wired circuit");
});
it("keeps local evidence without sending a save and exposes download failure", async () => {
  show();
  click("Attach evidence");
  await screen.findByText("evidence.png");
  expect(f.act).not.toHaveBeenCalled();
  f.download.mockRejectedValue(Error("download offline"));
  click("Preview");
  click("Download evidence.png");
  await screen.findByText("Error: download offline");
});

it.each([10, 90])("compares week-two progress against a previous submitted week: %s", (prior) => {
  const old = {
    ...f.report,
    id: "p:w1",
    week: 1,
    status: "submitted",
    fields: { ...filled(), progressPercent: String(prior) },
  };
  f.report = { ...f.report, id: "p:w2", week: 2, submittedAt: "2026-12-01T10:00:00Z" };
  f.state.reports = [old, f.report];
  show();
  expect(
    screen.getByText(
      new RegExp((prior === 10 ? "\\+15" : "-65") + " points since the previous submitted report"),
    ),
  ).toBeTruthy();
});
it("opens an older saved edit and supports legacy delay flags without dropping its attachments", () => {
  const fields = filled();
  delete (fields as any).hasDelays;
  delete (fields as any).recovery;
  f.report.status = "submitted";
  f.report.editableDraft = {
    fields: { ...fields, delays: "Parts delayed" },
    attachments: [{ id: "log", name: "bench.txt", mime: "text/plain", uri: "file:bench" }],
  };
  show();
  expect(screen.getByLabelText("Completed Work")).toBeTruthy();
  expect(screen.getByText("bench.txt")).toBeTruthy();
  click("Cancel editing");
  expect(screen.queryByLabelText("Completed Work")).toBeNull();
});
it("retains unsaved work when creation of the next optional report is refused", async () => {
  f.act.mockResolvedValue(false);
  show({
    live: { state: f.state, act: f.act, version: () => ({ revision: 1 }), upload: f.upload },
  });
  click("Start next weekly report");
  await waitFor(() => expect(f.act).toHaveBeenCalled());
  expect(f.navigate).not.toHaveBeenCalled();
});
