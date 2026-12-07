import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ReferenceProject } from "../../../mobile/src/native/ProjectDetails";
const state = vi.hoisted(() => ({ workspace: null as any, push: vi.fn() }));
vi.mock("../../../mobile/src/native/StudentReference", () => ({
  useProjectWorkspace: () => state.workspace,
  project: {
    status: "In Progress",
    subtitle: "Demo subtitle",
    deadline: "2026-12-01",
    milestone: 3,
    milestoneCount: 5,
    budget: 100,
    spent: 20,
  },
  projectBom: [
    { name: "Available resistor", quantity: 2, cost: 4, available: true },
    { name: "Missing sensor", quantity: 1, cost: 10, available: false },
  ],
}));
vi.mock("../../../mobile/src/native/router", () => ({ router: { push: state.push } }));
vi.mock("../../../mobile/src/native/ProjectFinance", () => ({
  LiveBudgetSummary: ({ onManage }: any) => <button onClick={onManage}>Manage finances</button>,
  LiveFinancePanel: () => <span>Live finances</span>,
}));
vi.mock("../../../mobile/src/native/ProjectAnalysis", () => ({
  LiveProjectAnalysis: () => <span>Project analysis</span>,
}));
vi.mock("../../../mobile/src/native/ProjectWorkForms", () => ({
  LiveTaskForm: () => <span>Live task form</span>,
  NativeProjectIssue: ({ issue }: any) => <span>{issue.title}</span>,
}));
vi.mock("@/features/shared/ReportsPanel", () => ({
  ReportsPanel: () => <span>Reports panel</span>,
}));
vi.mock("@/components/ProjectPhoto", () => ({ ProjectPhoto: () => null }));
vi.mock("@/components/Disclosure", () => ({
  Disclosure: ({ children }: any) => <div>{children}</div>,
}));
vi.mock("@/i18n", () => ({
  useLanguage: () => ({ formatLongDate: () => "December 1", ltr: (s: string) => s }),
}));
vi.mock("@/components/TouchTarget", () => ({
  TouchTarget: ({ children, onPress, disabled, accessibilityRole }: any) => (
    <button role={accessibilityRole} disabled={disabled} onClick={onPress}>
      {children}
    </button>
  ),
}));
vi.mock("@/components/MobileInput", () => ({
  MobileInput: ({ accessibilityLabel, value, onChangeText }: any) => (
    <input
      aria-label={accessibilityLabel}
      value={value}
      onChange={(e) => onChangeText(e.target.value)}
    />
  ),
}));
vi.mock("@/components", () => ({
  AppText: ({ children, accessibilityRole }: any) => (
    <span role={accessibilityRole}>{children}</span>
  ),
  Button: ({ title, onPress, disabled }: any) => (
    <button onClick={onPress} disabled={disabled}>
      {title}
    </button>
  ),
}));
vi.mock("@/components/MobileKit", () => ({
  kit: {},
  SelectField: ({label,value,options,onChange}:any)=><select aria-label={label} value={value} onChange={e=>onChange(e.target.value)}>{options.map((o:any)=><option key={o.id} value={o.id}>{o.label}</option>)}</select>,
  useCopy: () => (en: string) => en,
  Panel: ({ children, title }: any) => (
    <section>
      {title}
      {children}
    </section>
  ),
  Ring: ({ value }: any) => <span>{value}%</span>,
  SegmentedControl: ({ options, value, onChange, accessibilityLabel }: any) => (
    <select
      aria-label={accessibilityLabel}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {options.map((o: any) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}));
beforeEach(() => {
  vi.useFakeTimers({toFake:["Date"]});
  vi.setSystemTime(new Date("2026-12-02T12:00:00Z"));
  state.push.mockReset();
  state.workspace = {
    liveMode: true,
    loading: false,
    error: null,
    saving: false,
    actorId: "self",
    project: {
      id: "project",
      status: "IN_PROGRESS",
      subtitle: "Subtitle",
      term: { name: "Term" },
      updatedAt: "version",
      issues: [{ id: "issue", title: "Live issue" }],
      supervisors: [{ id: "advisor", name: "Advisor" }],
    },
    details: { title: "Project" },
    abstract: "Abstract",
    members: [
      { id: "self", name: "Me" },
      { id: "other", name: "Partner" },
    ],
    teamTasks: [
      {
        id: "task",
        owner: 0,
        title: "Own task",
        description: "Wire it",
        due: "2026-12-02",
        inProgress: false,
      },
      { id: "done", owner: 0, title: "Done task", due: "2026-12-01" },
      { id: "progress", owner: 0, title: "Progress task", due: "2026-12-02", inProgress: true },
      { id: "other", owner: 1, title: "Partner task", due: "2026-12-03" },
    ],
    completed: ["done"],
    progress: 25,
    completedCount: 1,
    taskCount: 4,
    teamActivity: [{ owner: 0, text: "Latest activity" }],
    openIssues: [{ id: "demoissue", title: "Demo issue" }],
    retryLoading: vi.fn(),
    saveDetails: vi.fn().mockResolvedValue(true),
    addIssue: vi.fn().mockResolvedValue(true),
    toggleTask: vi.fn().mockResolvedValue(true),
    logTeamActivity: vi.fn(),
    updateStatus: vi.fn(),
  };
});
afterEach(()=>{cleanup();vi.useRealTimers();});
const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
it.each([true, false])("missing project explains loading or retry (loading=%s)", (loading) => {
  state.workspace.project = null;
  state.workspace.loading = loading;
  render(<ReferenceProject />);
  expect(screen.getByRole("alert").textContent).toContain(
    loading ? "Loading" : "No project assigned",
  );
  if (!loading) {
    fireEvent.click(screen.getByText("Retry loading"));
    expect(state.workspace.retryLoading).toHaveBeenCalled();
  }
});
it("project details retain failed edits and save the original optimistic revision", async () => {
  state.workspace.saveDetails.mockResolvedValueOnce(false).mockResolvedValue(true);
  render(<ReferenceProject />);
  fireEvent.click(screen.getByText("Edit abstract"));
  fill("Project title", "Changed");
  fill("Subtitle", "New subtitle");
  fill("Project abstract", "Changed abstract");
  fireEvent.click(screen.getByText("Save project details"));
  await waitFor(() => expect(state.workspace.saveDetails).toHaveBeenCalledTimes(1));
  expect(screen.getByLabelText("Project title")).toHaveValue("Changed");
  fireEvent.click(screen.getByText("Save project details"));
  await screen.findByText("Edit abstract");
  expect(state.workspace.saveDetails).toHaveBeenLastCalledWith(
    "Changed",
    "Changed abstract",
    "New subtitle",
    "version",
  );
  fireEvent.click(screen.getByText("Refresh project"));
  expect(state.workspace.retryLoading).toHaveBeenCalled();
  fireEvent.click(screen.getByText("Manage finances"));
  expect(screen.getByText("Live finances")).toBeTruthy();
  expect(screen.getByText("Project analysis")).toBeTruthy();
});
it("issues retain failed input, clear success and reports remain accessible", async () => {
  state.workspace.addIssue.mockResolvedValueOnce(false).mockResolvedValue(true);
  render(<ReferenceProject />);
  fill("Issue description", " New issue ");
  fireEvent.click(screen.getAllByRole("button", { name: "Add issue" })[1]);
  await waitFor(() => expect(state.workspace.addIssue).toHaveBeenCalledTimes(1));
  expect(screen.getByLabelText("Issue description")).toHaveValue(" New issue ");
  fireEvent.click(screen.getAllByRole("button", { name: "Add issue" })[1]);
  await waitFor(() => expect(screen.getByLabelText("Issue description")).toHaveValue(""));
  fireEvent.click(screen.getByText("Weekly report"));
  expect(screen.getByText("Reports panel")).toBeTruthy();
});
it("task section exposes supervisors, permits own task changes and protects teammates", async () => {
  render(<ReferenceProject initial="Team & Tasks" />);
  expect(screen.getByText("Live task form")).toBeTruthy();
  expect(screen.getByText(/Supervisor/)).toBeTruthy();
  const own = screen.getByRole("checkbox", { name: /Own task/ });
  fireEvent.click(own);
  expect(state.workspace.toggleTask).toHaveBeenCalledWith("task");
  await waitFor(() => expect(state.workspace.logTeamActivity).toHaveBeenCalled());
  expect(screen.getByRole("checkbox", { name: /Partner task/ })).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox", { name: /Done task/ }));
  await waitFor(() =>
    expect(state.workspace.logTeamActivity).toHaveBeenCalledWith(
      0,
      expect.stringContaining("Reopened"),
    ),
  );
  fireEvent.click(screen.getByText("Start task"));
  expect(state.workspace.updateStatus).toHaveBeenCalledWith("task", "IN_PROGRESS");
});
it("loading and errors with retained project expose retry without discarding the project", () => {
  state.workspace.loading = true;
  state.workspace.error = "Offline";
  render(<ReferenceProject />);
  expect(screen.getByRole("alert").textContent).toBe("Offline");
  fireEvent.click(screen.getByText("Retry loading"));
  expect(state.workspace.retryLoading).toHaveBeenCalled();
  fireEvent.click(screen.getAllByRole("button", { name: "Add issue" })[0]);
  expect(screen.getByText("Project abstract")).toBeTruthy();
  fireEvent.click(screen.getByText("Edit abstract"));
  fireEvent.click(screen.getByText("Close editor"));
  expect(screen.queryByLabelText("Project title")).toBeNull();
});
it("reference preview retains its component and task presentation separately from live data", () => {
  state.workspace.liveMode = false;
  render(<ReferenceProject />);
  expect(screen.getByText("Demo issue")).toBeTruthy();
  expect(screen.getByText(/December 1/)).toBeTruthy();
  fill("Project sections", "Components");
  expect(screen.getByText("Available resistor")).toBeTruthy();
  expect(screen.getByText("Missing sensor")).toBeTruthy();
  fill("Project sections", "Team & Tasks");
  fireEvent.click(screen.getByText("Add task"));
  expect(state.push).toHaveBeenCalledWith("/native/student/tasks");
});

it("opens archived task weeks without offering edits or future weeks",()=>{
 state.workspace.project.readOnly=true;
 state.workspace.teamTasks.forEach((t:any)=>t.due="2025-10-01");
 render(<ReferenceProject initial="Team & Tasks" />);
 expect(screen.getByRole("checkbox",{name:/Own task/})).toBeDisabled();
 expect(screen.getByLabelText("Task week")).toHaveValue("2025-09-29");
 expect(screen.getByLabelText("Task week").querySelectorAll("option")).toHaveLength(1);
 expect(screen.queryByText("Live task form")).toBeNull();
});
it("keeps empty archives usable when there are no stored weeks",()=>{
 state.workspace.project.readOnly=true;state.workspace.teamTasks=[];
 render(<ReferenceProject initial="Team & Tasks"/>);expect(screen.getByLabelText("Task week")).toBeTruthy();
});
