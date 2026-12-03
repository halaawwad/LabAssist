import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  LiveTaskForm,
  NativeProjectIssue,
  LiveProjectIssues,
} from "../../../mobile/src/native/ProjectWorkForms";
vi.mock("@/components/DateField", () => ({
  DateField: ({ label, value, onChange, minimum, error }: any) => (
    <><input aria-label={label} value={value} min={minimum} onChange={e => onChange(e.target.value)} />{error && <span role="alert">{error}</span>}</>
  ),
}));
const state = vi.hoisted(() => ({ workspace: null as any }));
vi.mock("../../../mobile/src/native/StudentReference", () => ({
  useProjectWorkspace: () => state.workspace,
}));
vi.mock("@/components", () => ({
  AppText: ({ children, accessibilityRole }: any) => (
    <span role={accessibilityRole}>{children}</span>
  ),
  Button: ({ title, onPress, disabled, loading }: any) => (
    <button disabled={disabled || loading} onClick={onPress}>
      {title}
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
vi.mock("@/components/MobileKit", () => ({
  kit: {},
  useCopy: () => (en: string) => en,
  Panel: ({ children, title }: any) => (
    <section>
      {title}
      {children}
    </section>
  ),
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
const issue = {
  id: "issue",
  title: "Sensor failure",
  description: "Noise",
  resolution: "",
  status: "OPEN",
  revision: 1,
};
beforeEach(() => {
  state.workspace = {
    actorId: "self",
    members: [
      { id: "self", name: "Me" },
      { id: "other", name: "Partner" },
    ],
    project: { issues: [] },
    saving: false,
    loading: false,
    error: null,
    createTask: vi.fn().mockResolvedValue(true),
    updateIssue: vi.fn().mockResolvedValue(true),
    addIssue: vi.fn().mockResolvedValue(true),
    retryLoading: vi.fn(),
  };
});
afterEach(cleanup);
const fill = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
it("task form validates input, selects an assignee, preserves failure and clears success", async () => {
  state.workspace.createTask.mockResolvedValueOnce(false).mockResolvedValue(true);
  render(<LiveTaskForm />);
  expect(screen.getByText("Save task")).toBeDisabled();
  fill("Task title", " Wire sensor ");
  fill("Description", " Details ");
  fill("Due date", "tomorrow");
  expect(screen.getByText("Save task")).toBeDisabled();
  fill("Due date", "2100-12-01");
  fill("Assignee", "other");
  fireEvent.click(screen.getByText("Save task"));
  await screen.findByText(/Could not add the task/);
  expect(screen.getByLabelText("Task title")).toHaveValue(" Wire sensor ");
  fireEvent.click(screen.getByText("Save task"));
  await screen.findByText("Task added.");
  expect(state.workspace.createTask).toHaveBeenLastCalledWith(
    "Wire sensor",
    "other",
    "Details",
    "2100-12-01",
  );
  expect(screen.getByLabelText("Task title")).toHaveValue("");
});
it("task form falls back when an assignee leaves and forbids missing project writes", () => {
  const view = render(<LiveTaskForm />);
  fill("Assignee", "other");
  state.workspace.members = [{ id: "self", name: "Me" }];
  view.rerender(<LiveTaskForm />);
  expect(screen.getByLabelText("Assignee")).toHaveValue("self");
  state.workspace.project = null;
  view.rerender(<LiveTaskForm />);
  fill("Task title", "Task");
  expect(screen.getByText("Save task")).toBeDisabled();
});
it("issue resolution is required, failed saves keep edits and successful saves close editor", async () => {
  state.workspace.updateIssue.mockResolvedValueOnce(false).mockResolvedValue(true);
  render(<NativeProjectIssue issue={issue as never} />);
  fireEvent.click(screen.getByText("Edit issue"));
  fill("Issue title", "Fixed sensor");
  fill("Description", "New details");
  fill("Status", "RESOLVED");
  expect(screen.getByText("Save issue")).toBeDisabled();
  fill("Resolution", "Replace cable");
  fireEvent.click(screen.getByText("Save issue"));
  await waitFor(() => expect(state.workspace.updateIssue).toHaveBeenCalledTimes(1));
  expect(screen.getByLabelText("Resolution")).toHaveValue("Replace cable");
  fireEvent.click(screen.getByText("Save issue"));
  await screen.findByText("Edit issue");
  expect(state.workspace.updateIssue).toHaveBeenLastCalledWith(
    expect.objectContaining({ revision: 1, status: "RESOLVED", resolution: "Replace cable" }),
  );
});
it("stale issue edits cannot overwrite newer revisions and can be cancelled", () => {
  const view = render(
    <NativeProjectIssue issue={{ ...issue, resolution: "Old resolution" } as never} />,
  );
  fireEvent.click(screen.getByText("Edit issue"));
  view.rerender(<NativeProjectIssue issue={{ ...issue, revision: 2 } as never} />);
  expect(screen.getByRole("alert").textContent).toContain("issue changed");
  expect(screen.getByText("Save issue")).toBeDisabled();
  fireEvent.click(screen.getByText("Cancel"));
  expect(screen.getByText("Edit issue")).toBeTruthy();
});
it("project issues expose retry, preserve failed input and add a valid issue", async () => {
  state.workspace.error = "Offline";
  state.workspace.loading = true;
  state.workspace.project.issues = [issue];
  state.workspace.addIssue.mockResolvedValueOnce(false).mockResolvedValue(true);
  render(<LiveProjectIssues />);
  expect(screen.getByText("Loading project…")).toBeTruthy();
  fireEvent.click(screen.getByText("Refresh project"));
  expect(state.workspace.retryLoading).toHaveBeenCalled();
  fill("Issue title", " New issue ");
  fireEvent.click(screen.getByText("Add issue"));
  await waitFor(() => expect(state.workspace.addIssue).toHaveBeenCalledTimes(1));
  expect(screen.getByLabelText("Issue title")).toHaveValue(" New issue ");
  fireEvent.click(screen.getByText("Add issue"));
  await waitFor(() => expect(screen.getByLabelText("Issue title")).toHaveValue(""));
  expect(state.workspace.addIssue).toHaveBeenLastCalledWith("New issue");
});
it("missing project has no create controls", () => {
  state.workspace.project = null;
  render(<LiveProjectIssues />);
  expect(screen.queryByText("Add issue")).toBeNull();
});

it("rejects historical deadlines, exposes calendar minimum and allows clearing an optional deadline", async () => {
  render(<LiveTaskForm />);
  fill("Task title", "New deadline task");
  expect(screen.getByLabelText("Due date").getAttribute("min")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  fill("Due date", "2004-01-05");
  expect(screen.getByText("Save task")).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent("Choose today or a future date.");
  fireEvent.click(screen.getByText("Save task"));
  expect(state.workspace.createTask).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Clear due date"));
  expect(screen.getByLabelText("Due date")).toHaveValue("");
  fireEvent.click(screen.getByText("Save task"));
  await screen.findByText("Task added.");
  expect(state.workspace.createTask).toHaveBeenCalledWith("New deadline task", "self", "", "");
});
