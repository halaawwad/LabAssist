import React, { useState } from "react";
import { render, screen, fireEvent, waitFor, cleanup, within, act } from "@testing-library/react";
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { WeeklyReportEditor } from "../../../frontend/student/src/components/WeeklyReportEditor";
import { WeeklyReportPaper } from "../../../frontend/student/src/components/WeeklyReportPaper";
import { WeeklyReportReadiness } from "../../../frontend/student/src/components/WeeklyReportReadiness";
import { blankWeekly, thisWeek } from "../../../frontend/student/src/lib/reports";
const f = vi.hoisted(() => ({
  weekly: {} as any,
  workspace: {} as any,
  api: {} as any,
  fail: false,
  readerError: false,
  nav: vi.fn(),
  profile: { name: "Noor Owaissi", photo: "photo.png" },
}));
vi.mock("@/lib/reports", async (original) => ({
  ...(await original<any>()),
  useReports: () => {
    const [weekly, set] = useState(f.weekly);
    return {
      weekly,
      setWeekly: (fn: any) => {
        if (f.fail) throw Error("storage");
        set(fn);
      },
    };
  },
}));
vi.mock("@/lib/projectWorkspace", () => ({
  project: { name: "CropBot", subtitle: "Robot" },
  teammates: [
    { name: "Noor Owaissi", initials: "NO" },
    { name: "Hala Awwad", initials: "HA" },
  ],
  useProjectWorkspace: () => f.workspace,
}));
vi.mock("@/lib/studentProfile", () => ({ useStudentProfile: () => ({ profile: f.profile }) }));
vi.mock("@/lib/weeklyApi", () => ({ useWeeklyApi: () => f.api }));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => f.nav }));
vi.mock("@/components/ProjectVisuals", () => ({
  ProgressRing: ({ children, label }: any) => <div aria-label={label}>{children}</div>,
}));
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: any) => (open ? <div role="dialog">{children}</div> : null),
  DialogContent: ({ children }: any) => <div>{children}</div>,
  DialogHeader: ({ children }: any) => <header>{children}</header>,
  DialogTitle: ({ children }: any) => <h2>{children}</h2>,
  DialogDescription: ({ children }: any) => <p>{children}</p>,
}));
const populated = () => ({
  ...blankWeekly(thisWeek(), 25),
  fields: {
    work: "Wired circuit",
    progress: 25,
    progressNote: "Measured voltage",
    tasks: "Connected sensor",
    hasDelays: false,
    delayReason: "",
    delayAction: "",
    problems: "None",
    plan: "Test prototype",
  },
});
const click = (name: string | RegExp) =>
  fireEvent.click(screen.getAllByRole("button", { name, exact: typeof name === "string" })[0]);
beforeEach(() => {
  f.weekly = { [thisWeek()]: populated() };
  f.fail = false;
  f.readerError = false;
  f.nav.mockReset();
  f.workspace = {
    live: false,
    project: {
      id: "p",
      name: "CropBot",
      subtitle: "Robot",
      students: [{ name: "Noor Owaissi" }, { name: "Hala Awwad" }],
    },
    progress: 25,
    completed: ["t1"],
    teamTasks: [
      { id: "t1", title: "Connected sensor" },
      { id: "t2", title: "Pending test" },
    ],
    setReport: vi.fn(),
    submitReport: vi.fn(),
    withdrawReport: vi.fn(),
    submitted: false,
  };
  f.api = {
    weekly: f.weekly,
    periods: [{ weekStart: thisWeek() }],
    loading: false,
    busy: false,
    error: "",
    saveReport: vi.fn(async () => true),
    submitReport: vi.fn(async () => true),
    withdraw: vi.fn(async () => true),
    upload: vi.fn(async () => ({
      id: "file",
      name: "evidence.png",
      url: "file.png",
      mime: "image/png",
    })),
  };
  vi.stubGlobal("requestAnimationFrame", (cb: any) => {
    cb();
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  vi.stubGlobal(
    "FileReader",
    class {
      result = "data:image/png;base64,AA";
      onload: any;
      onerror: any;
      readAsDataURL() {
        f.readerError ? this.onerror() : this.onload();
      }
    },
  );
  HTMLElement.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it("requires completed essentials and valid progress before showing a submission preview", () => {
  f.weekly[thisWeek()] = blankWeekly(thisWeek(), 0);
  render(<WeeklyReportEditor />);
  click("Preview");
  expect(screen.getByRole("status").textContent).toContain("Please complete");
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.change(screen.getByRole("spinbutton"), {
    target: { value: "101" },
  });
  click("Preview");
  expect(screen.getByText("Progress must be between 0 and 100%.")).toBeTruthy();
});
it("edits all weekly fields and optional delay recovery, without saving until asked", async () => {
  render(<WeeklyReportEditor />);
  fireEvent.click(screen.getByLabelText("We experienced a delay this week"));
  for (const [name, value] of [
    ["Completed Work", "Bench tests"],
    ["Tasks Completed", "Two sensor tests"],
    ["Progress Description", "50% wired"],
    ["Delay Reason", "Late part"],
    [/Recovery Plan/, "Borrow part"],
    ["Problems", "Power issue"],
    ["Next Week Plan", "Retest"],
  ]) {
    fireEvent.change(screen.getByLabelText(name), { target: { value } });
  }
  fireEvent.change(screen.getByRole("spinbutton"), {
    target: { value: "50" },
  });
  click("Save as Draft");
  await screen.findByText(/Draft saved. Find it under/);
  expect(screen.getByText(/Continue writing/)).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
});
it("confirms local submission and records a version only after preview confirmation", async () => {
  render(<WeeklyReportEditor />);
  click("Preview");
  expect(f.workspace.submitReport).not.toHaveBeenCalled();
  click("Back to editing");
  click("Preview");
  click("Confirm Submission");
  await screen.findByText("Report submitted. You can edit or withdraw it until it is reviewed.");
  expect(f.workspace.submitReport).toHaveBeenCalledOnce();
  expect(f.workspace.setReport).toHaveBeenCalledWith("Wired circuit");
});
it.each([true, false])(
  "handles live save/submit results without fabricating success (%s)",
  async (success) => {
    f.workspace.live = true;
    f.api.saveReport.mockResolvedValue(success);
    f.api.submitReport.mockResolvedValue(success);
    render(<WeeklyReportEditor />);
    fireEvent.change(screen.getByLabelText("Completed Work"), {
      target: { value: "Updated wiring" },
    });
    click("Save as Draft");
    await waitFor(() => expect(f.api.saveReport).toHaveBeenCalled());
    expect(f.api.saveReport.mock.calls[0][0].fields.work).toBe("Updated wiring");
    if (success) await screen.findByText("Draft saved.");
    click("Preview");
    click("Confirm Submission");
    await waitFor(() => expect(f.api.submitReport).toHaveBeenCalled());
    expect(!!screen.queryByText("Report submitted.")).toBe(success);
  },
);
it("keeps unsaved writing visible when local persistence fails", () => {
  f.fail = true;
  render(<WeeklyReportEditor />);
  fireEvent.change(screen.getByLabelText("Completed Work"), {
    target: { value: "Keep this writing" },
  });
  click("Save as Draft");
  expect(
    screen.getByText("Your report was not saved. Your input is preserved; try again."),
  ).toBeTruthy();
  expect((screen.getByLabelText("Completed Work") as HTMLTextAreaElement).value).toBe(
    "Keep this writing",
  );
});
it("imports completed tasks without duplicates and links to the team", () => {
  render(<WeeklyReportEditor />);
  click("Import completed team tasks");
  expect((screen.getByLabelText("Tasks Completed") as HTMLTextAreaElement).value).toBe(
    "Connected sensor",
  );
  click("View team");
  expect(f.nav).toHaveBeenCalledWith({ to: "/team" });
});
it("does not invent completed tasks and allows canceling edits", () => {
  f.workspace.completed = [];
  render(<WeeklyReportEditor />);
  click("Import completed team tasks");
  expect(screen.getByText(/No completed team tasks recorded/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Completed Work"), { target: { value: "Temporary" } });
  click("Cancel editing");
  expect((screen.getByLabelText("Completed Work") as HTMLTextAreaElement).value).toBe(
    "Wired circuit",
  );
});
it("allows editing/withdrawing an unopened submission but preserves reviewed work", async () => {
  f.weekly[thisWeek()] = {
    ...populated(),
    status: "Submitted",
    submittedAt: "2026-12-06T10:00:00Z",
    versions: [
      {
        id: "old",
        at: "2026-12-05T10:00:00Z",
        author: "Noor",
        fields: populated().fields,
        state: "SUBMITTED",
      },
    ],
  };
  render(<WeeklyReportEditor />);
  click("Edit Submission");
  expect(screen.getByLabelText("Completed Work")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Completed Work"), { target: { value: "New findings" } });
  click("Save editable draft");
  await screen.findByText(/Draft saved. Find it under/);
  click("Withdraw Submission");
  click("Keep submission");
  click("Withdraw Submission");
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "Withdraw Submission" }),
  );
  await screen.findByText("Submission withdrawn. Your report is saved as a draft.");
  expect(f.workspace.withdrawReport).toHaveBeenCalledOnce();
});
it.each([true, false])("uses the real withdrawal result (%s)", async (success) => {
  f.workspace.live = true;
  f.weekly[thisWeek()].status = "Submitted";
  f.api.withdraw.mockResolvedValue(success);
  render(<WeeklyReportEditor />);
  click("Withdraw Submission");
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "Withdraw Submission" }),
  );
  await waitFor(() => expect(f.api.withdraw).toHaveBeenCalledWith(thisWeek()));
  expect(!!screen.queryByText("Submission withdrawn; history retained.")).toBe(success);
});
it("shows an immutable reviewed paper and all supervisor feedback entries", () => {
  f.weekly[thisWeek()] = {
    ...populated(),
    status: "Reviewed",
    firstViewedAt: "2026-12-06",
    feedback: { text: "Measured results needed", name: "Ashraf", date: "Dec 6" },
    feedbackHistory: [
      { id: "a", text: "First comment", name: "Ashraf", date: "Dec 5" },
      { id: "b", text: "Second comment", name: "Ashraf", date: "Dec 6" },
    ],
  };
  render(<WeeklyReportEditor />);
  expect(screen.queryByLabelText("Completed Work")).toBeNull();
  expect(screen.getByText("First comment")).toBeTruthy();
  expect(screen.getByText("Second comment")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Edit Submission" })).toBeNull();
});
it("validates attachment size/type, handles failed reads and removes selected attachments", () => {
  f.weekly[thisWeek()].attachments = [
    { id: "existing", name: "proof.txt", url: "data:text/plain,a", image: false },
  ];
  render(<WeeklyReportEditor />);
  const input = screen.getByLabelText("Weekly report attachment");
  fireEvent.change(input, { target: { files: [] } });
  fireEvent.change(input, {
    target: { files: [new File(["x"], "bad.exe", { type: "application/exe" })] },
  });
  expect(screen.getByText(/Choose a JPG, PNG, WebP, PDF or text file/)).toBeTruthy();
  f.readerError = true;
  fireEvent.change(input, { target: { files: [new File(["x"], "x.png", { type: "image/png" })] } });
  expect(screen.getByText("Could not read this attachment.")).toBeTruthy();
  click("Remove proof.txt");
  expect(screen.queryByText("proof.txt")).toBeNull();
});
it.each([true, false])(
  "uploads live evidence and preserves the report on failure (%s)",
  async (success) => {
    f.workspace.live = true;
    if (!success) f.api.upload.mockRejectedValue(Error("offline"));
    render(<WeeklyReportEditor />);
    fireEvent.change(screen.getByLabelText("Weekly report attachment"), {
      target: { files: [new File(["png"], "evidence.png", { type: "image/png" })] },
    });
    await waitFor(() => expect(f.api.upload).toHaveBeenCalled());
    if (success) expect(await screen.findByText("evidence.png")).toBeTruthy();
    else
      expect(
        await screen.findByText(
          "Could not upload this attachment. Retry; your report is preserved.",
        ),
      ).toBeTruthy();
  },
);
it("keeps reporting optional and explains missing periods and loading state", () => {
  f.workspace.live = true;
  f.api.periods = [];
  render(<WeeklyReportEditor />);
  expect(screen.getByText("No reporting periods have been configured for this term.")).toBeTruthy();
  expect(
    (screen.getByRole("button", { name: "Save as Draft" }) as HTMLButtonElement).disabled,
  ).toBe(true);
  click(/Saved Drafts/);
  expect(
    screen.getByText("Saved reports will appear here when you choose Save as Draft."),
  ).toBeTruthy();
});
it("renders complete paper evidence, delayed recovery and legacy feedback without editing", () => {
  const report = {
    ...populated(),
    submittedAt: "2026-12-06T10:00:00Z",
    author: "Noor",
    feedback: { name: "Ashraf", date: "Dec 6", text: "Review tests" },
    attachments: [
      { id: "i", name: "Photo", url: "data:image/png,a", image: true },
      { id: "d", name: "Log", url: "data:text/plain,b", image: false },
    ],
    fields: {
      ...populated().fields,
      hasDelays: true,
      delayReason: "Parts late",
      delayAction: "Borrowed part",
    },
  };
  f.workspace.live = true;
  render(<WeeklyReportPaper report={report as any} />);
  expect(screen.getByText("Review tests")).toBeTruthy();
  expect(screen.getByAltText("Photo")).toBeTruthy();
  expect(screen.getByText("Borrowed part")).toBeTruthy();
  expect(screen.getByText("Noor Owaissi")).toBeTruthy();
});
it("renders blank optional fields and readiness steps that focus their target", () => {
  const fields = blankWeekly(thisWeek(), 0).fields;
  render(
    <>
      <textarea id="weekly-work" />
      <WeeklyReportReadiness fields={fields} locked={false} />
      <WeeklyReportPaper report={blankWeekly(thisWeek(), 0)} />
    </>,
  );
  click(/Achievements/);
  expect(document.activeElement?.id).toBe("weekly-work");
  expect(screen.getByText("No summary added.")).toBeTruthy();
  expect(screen.getByText("No attachments added.")).toBeTruthy();
});
it("keeps an archived draft read-only even when its old status is Draft", () => {
  f.workspace.live = true;
  f.workspace.project.readOnly = true;
  render(<WeeklyReportEditor />);
  expect(screen.queryByLabelText("Completed Work")).toBeNull();
  expect(screen.queryByRole("button", { name: "Save as Draft" })).toBeNull();
  expect(screen.getByText("Wired circuit")).toBeTruthy();
});
it("creates a replacement submitted version while retaining previous submissions", async () => {
  const report = populated();
  f.weekly[thisWeek()] = {
    ...report,
    status: "Submitted",
    submittedAt: "2026-12-05T10:00:00Z",
    attachments: [{ id: "proof", name: "proof.txt", url: "data:text/plain,a", image: false }],
    versions: [
      {
        id: "one",
        state: "SUPERSEDED",
        at: "2026-12-03T10:00:00Z",
        author: "Hala",
        fields: report.fields,
        attachments: [],
      },
      {
        id: "two",
        state: "SUBMITTED",
        at: "2026-12-05T10:00:00Z",
        author: "Noor",
        fields: report.fields,
        attachments: [],
      },
    ],
  };
  render(<WeeklyReportEditor />);
  click("Edit Submission");
  fireEvent.change(screen.getByLabelText("Completed Work"), {
    target: { value: "Measured under load" },
  });
  click("Preview");
  click("Confirm Changes");
  await screen.findByText("Submitted report updated.");
  expect(screen.getByText("Previous submissions (2)")).toBeTruthy();
  expect(screen.getByText("Measured under load")).toBeTruthy();
});
it("reports negative progress changes against the previous real submission and loads an older optional week", () => {
  const previous = new Date(thisWeek() + "T12:00:00Z");
  previous.setUTCDate(previous.getUTCDate() - 7);
  f.weekly[previous.toISOString().slice(0, 10)] = {
    ...populated(),
    week: previous.toISOString().slice(0, 10),
    status: "Submitted",
    fields: { ...populated().fields, progress: 75 },
  };
  render(<WeeklyReportEditor />);
  expect(screen.getByText("-50 points")).toBeTruthy();
  const choices = document.querySelectorAll(".reports-history > button");
  fireEvent.click(choices[2]);
  expect(screen.getByRole("button", { name: "Save as Draft" })).toBeTruthy();
});
it("attaches local evidence before and after editing and removes unsaved attachment changes", async () => {
  render(<WeeklyReportEditor />);
  const input = screen.getByLabelText("Weekly report attachment");
  click(/Attach evidence/);
  fireEvent.change(input, {
    target: { files: [new File(["png"], "first.png", { type: "image/png" })] },
  });
  await screen.findByText("first.png");
  fireEvent.change(screen.getByLabelText("Completed Work"), { target: { value: "More tests" } });
  fireEvent.change(input, {
    target: { files: [new File(["log"], "second.txt", { type: "text/plain" })] },
  });
  await screen.findByText("second.txt");
  click("Remove second.txt");
  expect(screen.queryByText("second.txt")).toBeNull();
  expect(screen.getByText("first.png")).toBeTruthy();
});
it("retains the report when attachment persistence fails", () => {
  f.fail = true;
  render(<WeeklyReportEditor />);
  fireEvent.change(screen.getByLabelText("Weekly report attachment"), {
    target: { files: [new File(["png"], "proof.png", { type: "image/png" })] },
  });
  expect(
    screen.getByText("Your report was not saved. Your input is preserved; try again."),
  ).toBeTruthy();
  expect(screen.queryByText("proof.png")).toBeNull();
});
it("denies withdrawal if the supervisor opens the report while its confirmation is visible", async () => {
  f.weekly[thisWeek()].status = "Submitted";
  const v = render(<WeeklyReportEditor />);
  click("Withdraw Submission");
  f.weekly[thisWeek()].firstViewedAt = "2026-12-06T10:00:00Z";
  v.rerender(<WeeklyReportEditor />);
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "Withdraw Submission" }),
  );
  await screen.findByText("This report has been reviewed and can no longer be withdrawn.");
  expect(f.workspace.withdrawReport).not.toHaveBeenCalled();
});
it("does not save or update fields before the live report has finished loading", () => {
  f.workspace.live = true;
  f.api.loading = true;
  f.api.error = "Could not load weekly report";
  render(<WeeklyReportEditor />);
  expect(screen.getByText("Could not load weekly report")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Completed Work"), { target: { value: "Unloaded edit" } });
  expect((screen.getByLabelText("Completed Work") as HTMLInputElement).value).toBe("Wired circuit");
  expect(
    (screen.getByRole("button", { name: "Save as Draft" }) as HTMLButtonElement).disabled,
  ).toBe(true);
});

it("blocks editing if a supervisor starts review during the preview confirmation", async () => {
  f.weekly[thisWeek()].status = "Submitted";
  const view = render(<WeeklyReportEditor />);
  click("Edit Submission");
  click("Preview");
  f.weekly[thisWeek()].firstViewedAt = "2026-12-06T10:00:00Z";
  view.rerender(<WeeklyReportEditor />);
  expect(screen.queryByRole("button", { name: "Confirm Changes" })).toBeNull();
  expect(f.workspace.submitReport).not.toHaveBeenCalled();
});

it("selects the archived submitted example when no current-week report exists", () => {
  const past = "2026-01-19";
  f.weekly = { [past]: { ...populated(), week: past, sample: true, status: "Reviewed" } };
  render(<WeeklyReportEditor />);
  expect(screen.getByText("Reported progress · example")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Save as Draft" })).toBeNull();
  expect(screen.getByText("Submitted example")).toBeTruthy();
});
it("opens a saved weekly edit separately from its submitted snapshot", () => {
  const past = "2026-01-19";
  const current = populated();
  f.weekly = {
    ...f.weekly,
    [past]: {
      ...current,
      week: past,
      status: "Submitted",
      editableDraft: {
        status: "Draft",
        fields: { ...current.fields, work: "Saved idea from January" },
        attachments: [],
        savedAt: "2026-01-20T10:00:00Z",
      },
    },
    "2026-01-12": { ...current, week: "2026-01-12", savedAt: "2026-01-12T10:00:00Z" },
  };
  render(<WeeklyReportEditor />);
  click(/Saved Drafts/);
  const list = document.getElementById("weekly-saved-draft-list")!;
  fireEvent.click(within(list).getByRole("button", { name: /Week of Jan 19/ }));
  expect(screen.getByLabelText("Completed Work")).toHaveProperty(
    "value",
    "Saved idea from January",
  );
  expect(f.weekly[past].fields.work).toBe("Wired circuit");
});
it("chooses a valid available live period when the stored week is outside the semester", async () => {
  f.workspace.live = true;
  f.api.periods = [{ weekStart: "2026-01-12" }, { weekStart: "2026-01-05" }];
  f.api.weekly = {
    "2026-01-12": {
      ...populated(),
      week: "2026-01-12",
      fields: { ...populated().fields, work: "Semester period work" },
    },
  };
  render(<WeeklyReportEditor />);
  await waitFor(() =>
    expect(screen.getByLabelText("Completed Work")).toHaveProperty("value", "Semester period work"),
  );
  expect(f.api.saveReport).not.toHaveBeenCalled();
});
