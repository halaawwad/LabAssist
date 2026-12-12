import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ProjectTeamTasks } from "../../../frontend/student/src/components/ProjectTeamTasks";
const state = vi.hoisted(() => ({ workspace: null as any, navigate: vi.fn() }));
vi.mock("@/lib/projectWorkspace", () => ({ useProjectWorkspace: () => state.workspace }));
vi.mock("@/lib/studentProfile", () => ({
  useStudentProfile: () => ({ profile: { name: "Local name", photo: "/avatar.png" } }),
}));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => state.navigate }));
vi.mock("@/components/TeamPersonalProgress", () => ({
  TeamPersonalProgress: ({ value, label }: any) => <span aria-label={label}>{value}%</span>,
}));
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-02T12:00:00Z"));
  state.navigate.mockReset();
  state.workspace = {
    members: [
      { name: "Live name", initials: "LN" },
      { name: "Partner", initials: "P" },
      { name: "Empty", initials: "E" },
    ],
    teamTasks: [
      { id: "open", owner: 0, title: "Wire sensor", due: "2026-12-02", inProgress: true },
      { id: "done", owner: 0, title: "Read datasheet", due: "2026-12-01" },
      { id: "other", owner: 1, title: "Build case", due: "2026-12-03" },
    ],
    completed: ["done"],
    teamActivity: [{ owner: 0, text: "Recent activity" }],
    live: true,
    saving: false,
    toggleTask: vi.fn(),
    logTeamActivity: vi.fn(),
  };
});
afterEach(() => { cleanup(); vi.useRealTimers(); });
it("shows persisted team names, filters tasks, and limits changes to own tasks", () => {
  render(<ProjectTeamTasks />);
  expect(screen.getByText("Live name")).toBeTruthy();
  expect(screen.getByText("Recent activity")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Complete Build case" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Complete Wire sensor" }));
  expect(state.workspace.toggleTask).toHaveBeenCalledWith("open");
  expect(state.workspace.logTeamActivity).toHaveBeenCalledWith(
    0,
    expect.stringContaining("Completed"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Reopen Read datasheet" }));
  expect(state.workspace.logTeamActivity).toHaveBeenCalledWith(
    0,
    expect.stringContaining("Reopened"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Open", exact: true }));
  expect(screen.queryByRole("button", { name: "Reopen Read datasheet" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Completed", exact: true }));
  expect(screen.queryByRole("button", { name: "Complete Wire sensor" })).toBeNull();
  expect(screen.getAllByText("No completed tasks here.")).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: "All", exact: true }));
  expect(screen.getByRole("button", { name: "Complete Wire sensor" })).toBeTruthy();
  fireEvent.click(screen.getByText("Manage Tasks"));
  expect(state.navigate).toHaveBeenCalledWith({ to: "/team" });
});
it("local preview uses profile identity and saves disable all task changes", () => {
  state.workspace.live = false;
  state.workspace.saving = true;
  render(<ProjectTeamTasks />);
  expect(screen.getByText("Local name")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Complete Wire sensor" })).toBeDisabled();
});

it("opens stored historical weeks and protects completed project task records", () => {
 state.workspace.project = {readOnly:true};
 state.workspace.teamTasks.forEach((t:any)=>t.due="2025-10-01");
 render(<ProjectTeamTasks />);
 expect(screen.getByRole("button",{name:"Complete Wire sensor"})).toBeDisabled();
 expect(screen.getByRole("combobox",{name:"Task week"}).textContent).toContain("2025");
});
it("handles historical projects without any dated tasks",()=>{
 state.workspace.project={readOnly:true};state.workspace.teamTasks=[];
 render(<ProjectTeamTasks />);expect(screen.getAllByText("No all tasks here.")).toHaveLength(3);
});
