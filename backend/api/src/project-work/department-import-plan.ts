import { randomUUID } from "node:crypto";
export type ImportAccount = {
  id: string;
  name: string;
  email: string;
  number: string;
  role: "Student" | "Supervisor" | "Workshop Manager";
  active: boolean;
  status?: string;
  linked: boolean;
  invited: boolean;
};
export type ImportGroup = {
  id: string;
  title?: string;
  projectNumber?: string;
  termId?: string;
  status: string;
  updatedAt?: string;
  studentIds: string[];
  supervisorIds: string[];
  studentSupervisors?: Record<string, string>;
};
export const columns = [
  "Project Number",
  "Project Name",
  "Supervisor Number",
  "Supervisor Name",
  "Supervisor Email",
  "Student Number",
  "Student Name",
  "Student Email",
] as const;
export type Column = (typeof columns)[number];
export type ImportWorkbook = {
  headers: string[];
  rows: { number: number; values: string[]; formula: boolean }[];
};
// The server rebuilds the plan from persisted accounts and groups, never from
// client-supplied ids, previews, roles or generated group objects.
export function planImport(
  book: ImportWorkbook,
  mapping: Record<Column, number>,
  accounts: ImportAccount[],
  groups: ImportGroup[],
  keep: string[],
  transfers: boolean,
  _policy: string,
  termId: string,
) {
  const review = {
    rows: [] as { number: number; values: string[]; errors: string[]; actions: string[] }[],
    errors: [] as string[],
    detailConflicts: [] as { key: string; description: string }[],
    transfers: [] as string[],
    accounts: accounts.map((a) => ({ ...a })),
    groups: groups.map((g) => ({
      ...g,
      studentIds: [...g.studentIds],
      supervisorIds: [...g.supervisorIds],
    })),
    summary: {
      accountsCreated: 0,
      accountsReused: 0,
      groupsCreated: 0,
      groupsReused: 0,
      assignmentsAdded: 0,
      transfers: 0,
    },
  };
  if (
    columns.some(
      (c) => !Number.isInteger(mapping[c]) || mapping[c] < 0 || mapping[c] >= book.headers.length,
    ) ||
    new Set(columns.map((c) => mapping[c])).size !== 8
  ) {
    review.errors.push("Map every field to a distinct valid column.");
    return review;
  }
  if (!book.rows.length) review.errors.push("No student rows to import.");
  const people = new Map<string, string>(),
    used = new Set<string>(),
    targets = new Map<string, ImportGroup>(),
    assignments = new Map<string, string>();
  for (const source of book.rows) {
    const values = columns.map((c) => (source.values[mapping[c]] ?? "").trim());
    const row = { number: source.number, values, errors: [] as string[], actions: [] as string[] };
    review.rows.push(row);
    if (source.formula) row.errors.push("Formula values are not allowed.");
    const [number, title, sn, sname, se, un, uname, ue] = values;
    if (!number || number.length > 80 || title.length > 220)
      row.errors.push("Invalid project number or title.");
    const person = (
      role: "Student" | "Supervisor",
      number: string,
      name: string,
      rawEmail: string,
    ) => {
      const email = rawEmail.toLowerCase(),
        key = `${role}:${number}`,
        detail = JSON.stringify([role, name, email]);
      if (
        !name ||
        name.length > 160 ||
        !(role === "Student" ? /^\d{8}$/ : /^\d{4}$/).test(number) ||
        !(role === "Student"
          ? email === `s${number}@stu.najah.edu`
          : /^[a-z0-9][a-z0-9._%+-]*@najah\.edu$/.test(email))
      )
        row.errors.push(`Invalid ${role.toLowerCase()} identity: ${number}`);
      if (people.has(key) && people.get(key) !== detail)
        row.errors.push(`Inconsistent details for ${number} in this workbook.`);
      people.set(key, detail);
      let found = review.accounts.find((a) => a.number === number);
      if (review.accounts.some((a) => a.email.toLowerCase() === email && a.number !== number))
        row.errors.push(`Email ${email} belongs to another account.`);
      if (found) {
        if (
          found.role !== role ||
          !["ACTIVE", "PENDING_ACTIVATION", "REFERENCE_ONLY"].includes(found.status ?? "")
        )
          row.errors.push(`Account ${number} cannot be assigned.`);
        if (found.name !== name || found.email.toLowerCase() !== email) {
          if (!review.detailConflicts.some((c) => c.key === key))
            review.detailConflicts.push({
              key,
              description: `Conflicting saved details for ${number}`,
            });
          if (!keep.includes(key))
            row.errors.push(`Confirm retaining saved details for ${number}.`);
        }
        if (!used.has(key)) review.summary.accountsReused++;
      } else {
        found = {
          id: randomUUID(),
          name,
          email,
          number,
          role,
          active: false,
          status: "PENDING_ACTIVATION",
          linked: true,
          invited: false,
        };
        review.accounts.push(found);
        review.summary.accountsCreated++;
      }
      used.add(key);
      row.actions.push(
        `${accounts.some((a) => a.id === found!.id) ? "Reuse" : "Create pending"} ${role.toLowerCase()} ${number}`,
      );
      return found;
    };
    const sup = person("Supervisor", sn, sname, se),
      student = person("Student", un, uname, ue);
    let target = targets.get(number);
    if (!target) {
      const previous = review.groups.find((g) => g.projectNumber === number);
      if (previous && ["COMPLETED", "ARCHIVED"].includes(previous.status))
        row.errors.push("Historical project cannot be changed by import.");
      if (previous?.title && title && previous.title !== title)
        row.errors.push("Project title conflicts with saved data.");
      target = previous ?? {
        id: randomUUID(),
        projectNumber: number,
        title,
        termId,
        status: "DRAFT",
        studentIds: [],
        supervisorIds: [],
      };
      if (previous) review.summary.groupsReused++;
      else {
        review.groups.push(target);
        review.summary.groupsCreated++;
      }
      target.studentSupervisors = {};
      targets.set(number, target);
    }
    if (title && target.title && title !== target.title)
      row.errors.push("Inconsistent project title.");
    const assignment = assignments.get(student.id);
    if (assignment && assignment !== number)
      row.errors.push("Student appears in different projects in this workbook.");
    assignments.set(student.id, number);
    const oldSup = target.studentSupervisors?.[student.id];
    if (oldSup && oldSup !== sup.id)
      row.errors.push("Student has conflicting individual supervisors.");
    target.studentSupervisors![student.id] = sup.id;
    if (!target.supervisorIds.includes(sup.id)) target.supervisorIds.push(sup.id);
    if (!target.studentIds.includes(student.id)) {
      target.studentIds.push(student.id);
      review.summary.assignmentsAdded++;
    }
  }
  for (const [student, number] of assignments) {
    const target = targets.get(number)!;
    for (const source of review.groups.filter(
      (g) => g.id !== target.id && g.status !== "ARCHIVED" && g.studentIds.includes(student),
    )) {
      if (source.status === "COMPLETED")
        review.errors.push("Cannot transfer from a completed project.");
      const label = `${student}: ${source.projectNumber} → ${number}`;
      review.transfers.push(label);
      review.summary.transfers++;
      if (!transfers) review.errors.push(`Confirm transfer: ${label}`);
      source.studentIds = source.studentIds.filter((id) => id !== student);
    }
  }
  for (const group of review.groups.filter((g) => g.status !== "ARCHIVED")) {
    if (group.studentIds.length < 2 || group.studentIds.length > 3 || !group.supervisorIds.length)
      review.errors.push(
        `Project ${group.projectNumber}: choose 2–3 students and at least one supervisor.`,
      );
    if (
      group.supervisorIds.some(
        (id) =>
          review.groups.filter((g) => g.status !== "ARCHIVED" && g.supervisorIds.includes(id))
            .length > 4,
      )
    )
      review.errors.push("Supervisor capacity is four projects per term.");
  }
  return review;
}
