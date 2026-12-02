import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { DepartmentGroups } from "../../../frontend/department/src/components/DepartmentGroups";
import {
  DepartmentGroupCard,
  readableLabel,
} from "../../../frontend/department/src/components/DepartmentGroupCard";
afterEach(cleanup);
const people = [1, 2, 3, 4, 5].map((i) => ({
  id: "s" + i,
  name: "Student " + i,
  number: "1234567" + i,
  email: `s1234567${i}@stu.najah.edu`,
  role: "Student",
  active: true,
  status: "ACTIVE",
  linked: false,
  invited: false,
}));
people.push({
  id: "a",
  name: "Advisor",
  number: "1234",
  email: "advisor@najah.edu",
  role: "Supervisor",
  active: true,
  status: "ACTIVE",
  linked: false,
  invited: false,
});
const groups = [
  {
    id: "g1",
    termId: "term",
    termName: "Term",
    title: "Source project",
    projectNumber: "P1",
    status: "DRAFT",
    studentIds: ["s1", "s2", "s3"],
    supervisorIds: ["a"],
    updatedAt: "version",
  },
  {
    id: "g2",
    termId: "term",
    title: "Target project",
    projectNumber: "P2",
    status: "DRAFT",
    studentIds: ["s4", "s5"],
    supervisorIds: ["a"],
    updatedAt: "other",
  },
];
it("group editor preserves selections after refusal and sends confirmed revision", async () => {
  const save = vi.fn().mockRejectedValueOnce(Error("Confirm transfer")).mockResolvedValue(true);
  render(
    <DepartmentGroups
      accounts={people as never}
      groups={groups as never}
      onSave={save}
      onCreateAccount={() => {}}
      openTerms={[{ id: "term", name: "Term" }]}
    />,
  );
  fireEvent.click(screen.getAllByRole("button", { name: /Edit group:/ })[1]);
  const d = within(screen.getByRole("dialog"));
  fireEvent.click(d.getByRole("checkbox", { name: /Student 3/ }));
  fireEvent.click(d.getByText("Save group"));
  await d.findByRole("alert");
  expect(d.getByRole("checkbox", { name: /Student 3/ })).toBeChecked();
  fireEvent.click(d.getByRole("checkbox", { name: "I confirm these transfers." }));
  fireEvent.click(d.getByText("Save group"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(save).toHaveBeenLastCalledWith(
    expect.objectContaining({ studentIds: ["s4", "s5", "s3"], updatedAt: "other" }),
    true,
  );
});
it("group editor creates a term draft, filters people and preserves failed save", async () => {
  const save = vi.fn().mockResolvedValue(false),
    create = vi.fn();
  render(
    <DepartmentGroups
      accounts={people as never}
      groups={[]}
      onSave={save}
      onCreateAccount={create}
      openTerms={[
        { id: "term", name: "Term" },
        { id: "next", name: "Next" },
      ]}
    />,
  );
  fireEvent.click(screen.getByText("Add group"));
  const d = within(screen.getByRole("dialog"));
  fireEvent.change(d.getByLabelText("Academic term"), { target: { value: "next" } });
  fireEvent.change(d.getByLabelText("Project number / code"), { target: { value: "NEW" } });
  fireEvent.change(d.getByLabelText("Project name (optional)"), {
    target: { value: "New project" },
  });
  fireEvent.change(d.getByLabelText("Find group people"), { target: { value: "Student 1" } });
  fireEvent.click(d.getByRole("checkbox", { name: /Student 1/ }));
  fireEvent.change(d.getByLabelText("Find group people"), { target: { value: "" } });
  fireEvent.click(d.getByRole("checkbox", { name: /Student 2/ }));
  fireEvent.click(d.getByRole("checkbox", { name: /Advisor/ }));
  fireEvent.click(d.getByText("Create missing student"));
  expect(create).toHaveBeenCalledWith("Student");
  fireEvent.click(d.getByText("Save group"));
  await d.findByRole("alert");
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({ termId: "next", title: "New project" }),
    false,
  );
  fireEvent.click(d.getByLabelText("Close group form"));
});
it("closed groups and missing identities remain explicit under search", () => {
  render(
    <DepartmentGroups
      accounts={[]}
      groups={
        [{ ...groups[0], status: "ARCHIVED", studentIds: ["missing"], supervisorIds: [] }] as never
      }
      onSave={vi.fn()}
      onCreateAccount={() => {}}
      openTerms={[]}
    />,
  );
  expect(screen.getByText("Add group")).toBeDisabled();
  expect(screen.getByRole("button", { name: /Edit group:/ })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Search groups"), { target: { value: "unmatched" } });
  expect(screen.getByText(/No matching groups/)).toBeTruthy();
});
it.each(["DRAFT", "IN_PROGRESS", "ON_HOLD", "COMPLETED", "ARCHIVED", "UNKNOWN"])(
  "group card expands identities and %s status",
  (status) => {
    render(
      <DepartmentGroupCard
        number="P1"
        title=" Group "
        students={people.slice(0, 4) as never}
        supervisors={people.slice(-1) as never}
        status={status}
        termName="Term"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Expand group details/ }));
    expect(screen.getByText("Term")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Collapse group details/ }));
    expect(readableLabel("11111111-1111-4111-8111-111111111111")).toBe("");
    expect(readableLabel()).toBe("");
  },
);
it("empty group card explains missing supervisor and one student", () => {
  render(
    <DepartmentGroupCard
      number=""
      students={people.slice(0, 1) as never}
      supervisors={[]}
      defaultExpanded
    />,
  );
  expect(screen.getByText("No supervisor assigned")).toBeTruthy();
  expect(screen.getByText("Untitled draft project")).toBeTruthy();
});
it("editing can remove an existing selection and cancellation leaves saved groups intact", () => {
  const save = vi.fn();
  render(
    <DepartmentGroups
      accounts={people as never}
      groups={groups as never}
      onSave={save}
      onCreateAccount={() => {}}
      openTerms={[{ id: "term", name: "Term" }]}
    />,
  );
  fireEvent.click(screen.getAllByRole("button", { name: /Edit group:/ })[0]);
  const d = within(screen.getByRole("dialog"));
  fireEvent.click(d.getByRole("checkbox", { name: /Student 3/ }));
  expect(d.getByRole("checkbox", { name: /Student 3/ })).not.toBeChecked();
  fireEvent.click(d.getByLabelText("Close group form"));
  expect(save).not.toHaveBeenCalled();
  expect(groups[0].studentIds).toHaveLength(3);
});

it("requires individual choices for multiple supervisors and preserves both assignments", async () => {
  const save = vi.fn().mockResolvedValue(true);
  const advisors = [...people, { ...people[5], id: "b", name: "Second Advisor", number: "9876" }];
  render(<DepartmentGroups accounts={advisors as never} groups={[]} onSave={save} onCreateAccount={() => {}} openTerms={[{ id: "term", name: "Term" }]} />);
  fireEvent.click(screen.getByText("Add group"));
  const d = within(screen.getByRole("dialog"));
  fireEvent.change(d.getByLabelText("Project number / code"), { target: { value: "P1" } });
  fireEvent.click(d.getByRole("checkbox", { name: /Student 1/ }));
  fireEvent.click(d.getByRole("checkbox", { name: /Student 2/ }));
  fireEvent.click(d.getByRole("checkbox", { name: /^Advisor/ }));
  fireEvent.click(d.getByRole("checkbox", { name: /Second Advisor/ }));
  const first = d.getByLabelText(/Responsible supervisor.*Student 1/) as HTMLSelectElement;
  const second = d.getByLabelText(/Responsible supervisor.*Student 2/) as HTMLSelectElement;
  expect(first.checkValidity()).toBe(false);
  expect(second.checkValidity()).toBe(false);
  fireEvent.change(first, { target: { value: "a" } });
  fireEvent.change(second, { target: { value: "b" } });
  expect(first.checkValidity()).toBe(true);
  expect(second.checkValidity()).toBe(true);
  fireEvent.click(d.getByText("Save group"));
  await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ studentSupervisors: [
    { studentId: "s1", supervisorId: "a" }, { studentId: "s2", supervisorId: "b" },
  ] }), false));
});
