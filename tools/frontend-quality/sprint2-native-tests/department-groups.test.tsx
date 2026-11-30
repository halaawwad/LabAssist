import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DepartmentGroupForm } from "../../../mobile/src/features/department/DepartmentGroupForm";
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
vi.mock("../../../mobile/src/features/department/DepartmentCards", () => ({
  readableNumber: (g: any) => g.projectNumber ?? "",
}));
vi.mock("@/components/MobileKit", () => ({
  useCopy: () => (en: string) => en,
  errorText: (_t: any, s: string) => s,
  FormSheet: ({ visible, title, children, footer, onClose }: any) =>
    visible ? (
      <div role="dialog" aria-label={title}>
        <button onClick={onClose}>Close</button>
        {children}
        {footer}
      </div>
    ) : null,
  Panel: ({ children, title }: any) => (
    <section>
      {title}
      {children}
    </section>
  ),
  Field: ({ label, value, onChangeText }: any) => (
    <input aria-label={label} value={value ?? ""} onChange={(e) => onChangeText(e.target.value)} />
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
afterEach(cleanup);
const people = [1, 2, 3, 4].map((i) => ({
  id: "s" + i,
  name: "Student " + i,
  number: "1234567" + i,
  email: "s" + i + "@example.test",
  role: "student",
  status: i === 4 ? "PENDING_ACTIVATION" : "ACTIVE",
}));
people.push({
  id: "advisor",
  name: "Advisor",
  number: "1234",
  email: "advisor@example.test",
  role: "supervisor",
  status: "ACTIVE",
});
const group = {
  id: "group",
  title: "Project",
  projectNumber: "P1",
  termId: "term",
  status: "DRAFT",
  studentIds: ["s1", "s2"],
  supervisorIds: ["advisor"],
};
function Harness({ initial = group, overrides = {}, save = vi.fn(), create = vi.fn() }: any) {
  const [draft, setDraft] = useState(initial),
    [search, setSearch] = useState(""),
    [confirmed, setConfirmed] = useState(false);
  return (
    <DepartmentGroupForm
      groupDraft={draft}
      setGroupDraft={setDraft}
      accountDraft={false}
      demoMode={false}
      ready
      saving={false}
      liveGroups={{
        saving: false,
        openTerms: [
          { id: "term", name: "Term" },
          { id: "next", name: "Next" },
        ],
      }}
      saveGroup={() => save(draft, confirmed)}
      peopleQuery={search}
      setPeopleQuery={setSearch}
      transfers={confirmed}
      setTransfers={setConfirmed}
      accounts={people as never}
      sources={[{ ...group, id: "source", studentIds: ["s1"] }]}
      error=""
      store={{ error: "" }}
      retry={<button>Retry storage</button>}
      onCreateAccount={create}
      roleName={(r) => (r === "student" ? "Student" : "Supervisor")}
      matches={(a, v) => (a.name + " " + a.number).toLowerCase().includes(v.trim().toLowerCase())}
      {...overrides}
    />
  );
}
const fill = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
it("new live group fields, people selection and explicit transfer consent reach save", () => {
  const save = vi.fn(),
    create = vi.fn();
  render(<Harness save={save} create={create} />);
  fill("Project number", "NEW");
  fill("Project name (optional)", "New project");
  fireEvent.click(screen.getByText("Confirm transfers"));
  fill("Academic term", "next");
  fireEvent.click(screen.getByText("✓ Student 1 · 12345671"));
  fireEvent.click(screen.getByText("Student 3 · 12345673"));
  fireEvent.click(screen.getByText("Confirm transfers"));
  fireEvent.click(screen.getByText("Save group"));
  expect(save).toHaveBeenLastCalledWith(
    expect.objectContaining({
      termId: "next",
      projectNumber: "NEW",
      title: "New project",
      studentIds: ["s2", "s3"],
    }),
    true,
  );
  fireEvent.click(screen.getAllByText("Create missing account")[0]);
  expect(create).toHaveBeenCalledWith("student");
  fireEvent.click(screen.getAllByText("Create missing account")[1]);
  expect(create).toHaveBeenCalledWith("supervisor");
  fireEvent.click(screen.getByText("Close"));
  expect(screen.queryByRole("dialog")).toBeNull();
});
it("three students disables adding a fourth, while deselection stays possible and clears confirmation", () => {
  const save = vi.fn();
  render(<Harness initial={{ ...group, studentIds: ["s1", "s2", "s3"] }} save={save} />);
  expect(screen.getByText("Student 4 · 12345674")).toBeDisabled();
  fireEvent.click(screen.getByText("Confirm transfers"));
  fireEvent.click(screen.getByText("✓ Student 3 · 12345673"));
  expect(screen.getByText("Student 4 · 12345674")).not.toBeDisabled();
  fireEvent.click(screen.getByText("Save group"));
  expect(save).toHaveBeenLastCalledWith(expect.anything(), false);
});
it("search, closed project eligibility, empty lists and selected pending records remain explicit", () => {
  render(
    <Harness
      initial={{ ...group, status: "IN_PROGRESS", updatedAt: "revision", studentIds: ["s1", "s4"] }}
    />,
  );
  expect(screen.queryByLabelText("Academic term")).toBeNull();
  expect(screen.getByText("✓ Student 4 · 12345674")).toBeTruthy();
  fill("Find people", "unmatched");
  expect(screen.getAllByText("No matching accounts.")).toHaveLength(2);
  fill("Find people", "Advisor");
  fireEvent.click(screen.getByText("✓ Advisor · 1234"));
  expect(screen.getByText("Advisor · 1234")).toBeTruthy();
});
it("load and save problems preserve the editor, and draft without term cannot save", () => {
  render(
    <Harness
      initial={{ ...group, termId: "", projectNumber: undefined, status: undefined }}
      overrides={{
        error: "Transfer confirmation required",
        store: { error: "Storage unavailable" },
      }}
    />,
  );
  expect(screen.getByRole("alert").textContent).toBe("Transfer confirmation required");
  expect(screen.getByText("Storage unavailable")).toBeTruthy();
  expect(screen.getByText("Retry storage")).toBeTruthy();
  expect(screen.getByText("Save group")).toBeDisabled();
});
it("demo and hidden account editor states retain their own boundaries", () => {
  const view = render(
    <Harness overrides={{ demoMode: true, ready: false, saving: true, sources: [] }} />,
  );
  expect(screen.queryByLabelText("Academic term")).toBeNull();
  expect(screen.getByText("Save group")).toBeDisabled();
  view.rerender(<Harness overrides={{ accountDraft: true }} />);
  expect(screen.queryByRole("dialog")).toBeNull();
});
it("source fallback labels and unavailable membership identities do not expose identifiers", () => {
  render(
    <Harness
      initial={{ ...group, studentIds: ["missing", "s2"] }}
      overrides={{
        sources: [{ id: "source", studentIds: ["missing"], title: "", projectNumber: "" }],
      }}
    />,
  );
  expect(screen.getByText(/Untitled project/)).toBeTruthy();
  expect(screen.queryByText("missing")).toBeNull();
});
