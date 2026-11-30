import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  ProjectWorkspaceProvider,
  useProjectWorkspace,
} from "../../../frontend/student/src/lib/projectWorkspace";
const state = vi.hoisted(() => ({
  enabled: true,
  client: { account: { id: "self" } },
  live: null as any,
  finance: { data: null },
}));
vi.mock("../../../shared/auth/web-session", () => ({
  apiMode: () => state.enabled,
  webClient: () => state.client,
}));
vi.mock("../../../shared/project-work/useLiveProject", () => ({
  useLiveProject: () => state.live,
}));
vi.mock("../../../shared/project-work/useProjectFinance", () => ({
  useProjectFinance: () => state.finance,
}));
vi.mock("../../../frontend/student/src/lib/useStoredState", async () => {
  const { useState, useRef } = await import("react");
  return {
    useStoredState: (_key: string, initial: any) => {
      const [value, set] = useState(initial),
        ref = useRef(value);
      return [
        value,
        (action: any) => {
          ref.current = typeof action === "function" ? action(ref.current) : action;
          set(ref.current);
        },
      ];
    },
  };
});
const wrapper = ({ children }: any) => (
  <ProjectWorkspaceProvider>{children}</ProjectWorkspaceProvider>
);
const load = () => renderHook(() => useProjectWorkspace(), { wrapper });
beforeEach(() => {
  state.enabled = true;
  state.live = {
    project: {
      id: "p",
      name: "Project",
      subtitle: "Subtitle",
      abstract: "Abstract",
      students: [
        { id: "other", name: "Other Student" },
        { id: "self", name: "Own Student" },
      ],
      tasks: [
        {
          id: "one",
          assignedTo: "self",
          title: "Own task",
          description: "Details",
          status: "IN_PROGRESS",
          needsHelp: true,
          dueOn: null,
          revision: 3,
        },
        {
          id: "two",
          assignedTo: "other",
          title: "Other task",
          description: "",
          status: "DONE",
          needsHelp: false,
          dueOn: "2026-12-01",
          revision: 4,
        },
      ],
    },
    saving: false,
    loading: false,
    error: null,
    save: vi.fn().mockResolvedValue(true),
    reload: vi.fn(),
  };
});
afterEach(cleanup);
it("provider is mandatory", () => {
  expect(() => renderHook(() => useProjectWorkspace())).toThrow(
    "ProjectWorkspaceProvider is required",
  );
});
it("live adapter maps stable IDs, puts the actor first and forwards optimistic revisions", async () => {
  const { result } = load();
  expect(result.current.members[0].initials).toBe("OS");
  expect(result.current.teamTasks[0]).toMatchObject({
    owner: 0,
    inProgress: true,
    help: true,
    due: "",
  });
  expect(result.current.completed).toEqual(["two"]);
  expect(result.current.progress).toBe(50);
  await act(async () => {
    await result.current.saveProjectDetails(
      { name: "New", subtitle: "Sub", abstract: "Text" },
      "version",
    );
    await result.current.createTask({ owner: 1, title: "Task", description: "Describe", due: "" });
    await result.current.toggleTask("two");
    await result.current.toggleTask("one");
    await result.current.toggleHelp(result.current.teamTasks[0]);
    await result.current.toggleHelp(result.current.teamTasks[1]);
    await result.current.addIssue("Issue", "Detail");
    await result.current.updateIssue({
      id: "issue",
      title: "Issue",
      description: "D",
      priority: "HIGH",
      status: "RESOLVED",
      resolution: "Fixed",
      revision: 7,
    });
  });
  expect(state.live.save).toHaveBeenCalledWith("", "PATCH", {
    name: "New",
    subtitle: "Sub",
    abstract: "Text",
    expectedUpdatedAt: "version",
  });
  expect(state.live.save).toHaveBeenCalledWith(
    "/tasks",
    "POST",
    expect.objectContaining({ assignedTo: "other", dueOn: null }),
  );
  expect(state.live.save).toHaveBeenCalledWith("/tasks/two", "PATCH", {
    expectedRevision: 4,
    status: "TODO",
    needsHelp: false,
  });
  expect(state.live.save).toHaveBeenCalledWith(
    "/issues/issue",
    "PATCH",
    expect.objectContaining({ expectedRevision: 7 }),
  );
  expect(
    await result.current.createTask({ owner: 99, title: "No", description: "", due: "" }),
  ).toBe(false);
  expect(await result.current.toggleTask("unknown")).toBe(false);
  result.current.logTeamActivity(0, "Ignored live preview");
});
it.each([
  ["Completed", "DONE"],
  ["In Progress", "IN_PROGRESS"],
  ["To Do", "TODO"],
])("live status %s maps to %s", async (label, status) => {
  const { result } = load();
  await act(async () => {
    await result.current.updateTaskStatus("one", label);
    await result.current.createTask({
      owner: 0,
      title: "Due task",
      description: "",
      due: "2026-12-01",
    });
  });
  expect(state.live.save).toHaveBeenCalledWith(
    "/tasks/one",
    "PATCH",
    expect.objectContaining({ status }),
  );
  expect(state.live.save).toHaveBeenCalledWith(
    "/tasks",
    "POST",
    expect.objectContaining({ dueOn: "2026-12-01" }),
  );
});
it("missing live project never replaces missing data with demo content", () => {
  state.live.project = null;
  const { result } = load();
  expect(result.current.details).toEqual({ name: "", subtitle: "", abstract: "" });
  expect(result.current.members).toEqual([]);
  expect(result.current.teamTasks).toEqual([]);
  expect(result.current.progress).toBe(0);
});
it("local preview edits, tasks, activity and submission state remain local", async () => {
  state.enabled = false;
  const { result } = load();
  const own = result.current.teamTasks.find((t) => t.owner === 0)!;
  await act(async () => {
    await result.current.saveProjectDetails({
      name: " Local ",
      subtitle: " Sub ",
      abstract: " Text ",
    });
    result.current.setAbstract("Edited");
    await result.current.createTask({ owner: 0, title: "Created", description: "D", due: "" });
    await result.current.toggleTask(own.id);
    result.current.logTeamActivity(0, "Worked");
    result.current.setReport("Report");
    result.current.submitReport();
    await result.current.addIssue("Blocker");
  });
  expect(result.current.details.name).toBe("Local");
  expect(result.current.submitted).toBe(true);
  expect(result.current.issues).toContain("Blocker");
  expect(result.current.completed).toContain(own.id);
  expect(result.current.teamActivity[0].text).toBe("Worked");
  await act(async () => {
    await result.current.toggleTask(own.id);
    await result.current.updateTaskStatus(own.id, "In Progress");
    await result.current.toggleHelp(result.current.teamTasks.find((t) => t.id === own.id)!);
    await result.current.updateTaskStatus(own.id, "Completed");
    result.current.withdrawReport();
  });
  expect(result.current.submitted).toBe(false);
  expect(result.current.teamTasks.find((t) => t.id === own.id)?.help).toBe(false);
  await act(async () => {
    await result.current.updateTaskStatus(own.id, "To Do");
  });
  expect(result.current.completed).not.toContain(own.id);
  expect(state.live.save).not.toHaveBeenCalled();
});
it("local validators reject invalid titles, ownership changes and reassignment", async () => {
  state.enabled = false;
  const { result } = load();
  await expect(
    result.current.saveProjectDetails({ name: "", subtitle: "", abstract: "x" }),
  ).rejects.toThrow("Enter a title");
  await expect(result.current.toggleTask("missing")).rejects.toThrow("assignee");
  await expect(result.current.updateTaskStatus("missing", "Other")).rejects.toThrow("assignee");
  const tasks = result.current.teamTasks;
  expect(() => result.current.setTeamTasks([{ ...tasks[0], owner: -1 }])).toThrow("Choose");
  expect(() =>
    result.current.setTeamTasks(
      tasks.map((t) => (t.owner === 1 ? { ...t, title: "Forbidden" } : t)),
    ),
  ).toThrow("assignee");
  expect(() =>
    result.current.setTeamTasks(tasks.map((t) => (t.owner === 0 ? { ...t, owner: 1 } : t))),
  ).toThrow("reassignment");
  await act(async () => {
    result.current.setTeamTasks(tasks);
  });
});
