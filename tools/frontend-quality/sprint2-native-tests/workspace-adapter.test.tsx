import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  ProjectWorkspaceProvider,
  useProjectWorkspace,
} from "../../../mobile/src/native/StudentReference";
const state = vi.hoisted(() => ({
  demo: false,
  account: { id: "self", role: "STUDENT" } as any,
  workspace: null as any,
  live: null as any,
}));
vi.mock("@/features/auth/client", () => ({
  authClient: {},
  get demoMode() {
    return state.demo;
  },
}));
vi.mock("@/state/NativeSession", () => ({ useNativeSession: () => ({ account: state.account }) }));
vi.mock("@/components/MobileKit", () => ({ useCopy: () => (en: string) => en }));
vi.mock("@/state/WorkspaceProvider", () => ({ useWorkspace: () => state.workspace }));
vi.mock("../../../shared/project-work/useLiveProject", () => ({
  useLiveProject: () => state.live,
}));
vi.mock("../../../shared/project-work/useProjectFinance", () => ({
  useProjectFinance: () => ({ data: null }),
}));
const wrapper = ({ children }: any) => (
  <ProjectWorkspaceProvider>{children}</ProjectWorkspaceProvider>
);
const load = () => renderHook(() => useProjectWorkspace(), { wrapper });
beforeEach(() => {
  state.demo = false;
  state.account = { id: "self", role: "STUDENT" };
  state.workspace = {
    actorId: "self",
    state: {
      projects: [
        { id: "demo", title: "Demo", description: "Demo abstract", studentIds: ["self", "other"] },
      ],
      users: [
        { id: "self", name: "Me" },
        { id: "other", name: "Partner" },
      ],
      tasks: [
        { id: "d1", projectId: "demo", ownerId: "self", title: "Demo task", done: true },
        {
          id: "d2",
          projectId: "demo",
          ownerId: "other",
          title: "Next task",
          dueDate: "2026-12-01",
          done: false,
        },
      ],
      issues: [
        { id: "issue1", projectId: "demo", title: "Stored issue", resolved: false },
        { id: "resolved", projectId: "demo", title: "Resolved issue", resolved: true },
      ],
      reports: [
        { projectId: "demo", kind: "weekly", week: 1, status: "draft" },
        { projectId: "demo", kind: "weekly", week: 2, status: "submitted" },
      ],
    },
    act: vi.fn().mockResolvedValue(true),
    saving: false,
    error: "",
    retryLoading: vi.fn(),
  };
  state.live = {
    project: {
      id: "live",
      name: "Live project",
      abstract: "Live abstract",
      subtitle: "Sub",
      students: [
        { id: "self", name: "Me" },
        { id: "other", name: "Partner" },
      ],
      tasks: [
        {
          id: "t1",
          assignedTo: "self",
          title: "One",
          description: "Details",
          dueOn: null,
          status: "DONE",
          needsHelp: true,
          revision: 2,
        },
        {
          id: "t2",
          assignedTo: "other",
          title: "Two",
          description: "",
          dueOn: "2026-12-01",
          status: "IN_PROGRESS",
          needsHelp: false,
          revision: 3,
        },
      ],
      issues: [
        { id: "open", status: "OPEN" },
        { id: "resolved", status: "RESOLVED" },
      ],
    },
    loading: false,
    saving: false,
    error: null,
    save: vi.fn().mockResolvedValue(true),
    reload: vi.fn(),
  };
});
afterEach(cleanup);
it("native workspace provider is mandatory", () => {
  expect(() => renderHook(() => useProjectWorkspace())).toThrow(
    "ProjectWorkspaceProvider is required",
  );
});
it("live native adapter maps IDs and forwards task, details and issue revisions", async () => {
  const { result } = load();
  expect(result.current.details.title).toBe("Live project");
  expect(result.current.progress).toBe(50);
  expect(result.current.teamTasks[1]).toMatchObject({
    owner: 1,
    inProgress: true,
    due: "2026-12-01",
  });
  expect(result.current.openIssues).toHaveLength(1);
  await act(async () => {
    await result.current.saveDetails("Name", "Abstract", "Subtitle", "version");
    await result.current.saveDetails("Name", "Abstract");
    await result.current.createTask("Task", "self", "D", "");
    await result.current.createTask("Due task", "other", "D", "2026-12-01");
    await result.current.toggleTask("t1");
    await result.current.toggleTask("t2");
    await result.current.addIssue("Short issue");
    await result.current.addIssue("x".repeat(250));
    await result.current.updateIssue({
      id: "issue",
      title: "I",
      description: "D",
      status: "RESOLVED",
      priority: "HIGH",
      resolution: "Fixed",
      revision: 5,
    });
  });
  expect(state.live.save).toHaveBeenCalledWith(
    "",
    "PATCH",
    expect.objectContaining({ expectedUpdatedAt: "version", subtitle: "Subtitle" }),
  );
  expect(state.live.save).toHaveBeenCalledWith("/tasks/t1", "PATCH", {
    expectedRevision: 2,
    status: "TODO",
    needsHelp: true,
  });
  expect(state.live.save).toHaveBeenCalledWith("/tasks/t2", "PATCH", {
    expectedRevision: 3,
    status: "DONE",
    needsHelp: false,
  });
  expect(state.live.save).toHaveBeenCalledWith(
    "/issues",
    "POST",
    expect.objectContaining({ title: "x".repeat(240), description: "x".repeat(250) }),
  );
  expect(state.live.save).toHaveBeenCalledWith(
    "/issues/issue",
    "PATCH",
    expect.objectContaining({ expectedRevision: 5 }),
  );
  expect(await result.current.updateStatus("missing", "DONE")).toBe(false);
  result.current.logTeamActivity(0, "Ignored live activity");
});
it.each(["missing", "load", "save", "conflict"])(
  "live native %s failure has a retryable message",
  (error) => {
    state.live.project = null;
    state.live.error = error;
    const { result } = load();
    expect(result.current.error.length).toBeGreaterThan(0);
    expect(result.current.details.id).toBe("");
    expect(result.current.members).toEqual([]);
    expect(result.current.progress).toBe(0);
    result.current.retryLoading();
    expect(state.live.reload).toHaveBeenCalled();
  },
);
it("live details fallback to an empty subtitle when no project is loaded", async () => {
  state.live.project = null;
  const { result } = load();
  await act(async () => {
    await result.current.saveDetails("Name", "Abstract");
  });
  expect(state.live.save).toHaveBeenCalledWith(
    "",
    "PATCH",
    expect.objectContaining({ subtitle: "" }),
  );
});
it("native demo actions remain local and issue samples deduplicate by stable ID", async () => {
  state.demo = true;
  const { result } = load();
  expect(result.current.liveMode).toBe(false);
  expect(result.current.submitted).toBe(true);
  expect(result.current.openIssues.some((x) => x.title === "Stored issue")).toBe(true);
  expect(
    result.current.openIssues.some((x) => x.title === "Distance sensor needs calibration"),
  ).toBe(false);
  expect(result.current.openIssues.some((x) => x.title === "Resolved issue")).toBe(false);
  await act(async () => {
    await result.current.saveDetails("New", "Text");
    await result.current.toggleTask("d1");
    await result.current.addIssue("Blocker");
    result.current.logTeamActivity(0, "Worked");
  });
  expect(state.workspace.act).toHaveBeenCalledWith({
    type: "project.edit",
    id: "demo",
    title: "New",
    description: "Text",
  });
  expect(state.workspace.act).toHaveBeenCalledWith({ type: "task.toggle", id: "d1" });
  expect(result.current.teamActivity[0].text).toBe("Worked");
});
it.each([null, { id: "advisor", role: "SUPERVISOR" }])(
  "non-student identity cannot enable student live mode (%j)",
  (account) => {
    state.account = account;
    state.workspace.actorId = "unknown";
    state.workspace.state.reports = [];
    const { result } = load();
    expect(result.current.liveMode).toBe(false);
    expect(result.current.details.title).toBe("Demo");
    expect(result.current.submitted).toBe(false);
  },
);
