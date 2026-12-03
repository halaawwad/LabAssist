import { columns, planImport } from "../../src/project-work/department-import-plan";
const book = () => ({
  headers: [...columns],
  rows: [
    {
      number: 2,
      formula: false,
      values: [
        "P1",
        "Project",
        "1234",
        "Advisor",
        "advisor@najah.edu",
        "20260001",
        "One",
        "s20260001@stu.najah.edu",
      ],
    },
    {
      number: 3,
      formula: false,
      values: [
        "P1",
        "Project",
        "1235",
        "Other advisor",
        "other@najah.edu",
        "20260002",
        "Two",
        "s20260002@stu.najah.edu",
      ],
    },
  ],
});
const mapping = Object.fromEntries(columns.map((c, i) => [c, i])) as Record<
  (typeof columns)[number],
  number
>;
const run = (
  b = book(),
  accounts: any[] = [],
  groups: any[] = [],
  keep: string[] = [],
  transfers = false,
) => planImport(b, mapping, accounts, groups, keep, transfers, "pending-drafts", "term");
it("maps every student to their row's supervisor and uses the selected term", () => {
  const r = run();
  expect(r.errors).toEqual([]);
  expect(r.rows.every((row) => !row.errors.length)).toBe(true);
  expect(r.groups[0].supervisorIds).toHaveLength(2);
  expect(new Set(Object.values(r.groups[0].studentSupervisors!)).size).toBe(2);
  expect(r.groups[0].termId).toBe("term");
});
it("reuses existing identities and groups and requires explicit conflict handling", () => {
  const original = run();
  const r = run(book(), original.accounts, original.groups);
  expect(r.summary.accountsCreated).toBe(0);
  expect(r.summary.groupsReused).toBe(1);
  const b = book();
  b.rows[0].values[6] = "Different name";
  expect(run(b, original.accounts, original.groups).rows[0].errors.length).toBeGreaterThan(0);
  expect(run(b, original.accounts, original.groups, ["Student:20260001"]).rows[0].errors).toEqual(
    [],
  );
});
it("rejects formulas, mismatched identities, duplicate emails and ambiguous individual assignment", () => {
  const b = book();
  b.rows[1].values[5] = "20260001";
  b.rows[1].values[7] = "s20260001@stu.najah.edu";
  b.rows[0].formula = true;
  const r = run(b);
  expect(r.rows[0].errors).toContain("Formula values are not allowed.");
  expect(r.rows[1].errors).toContain("Student has conflicting individual supervisors.");
  b.rows[0].values[2] = "invalid";
  expect(run(b).rows[0].errors.length).toBeGreaterThan(0);
});
it("rejects missing mappings, empty workbooks and groups outside capacity", () => {
  expect(
    planImport(
      book(),
      { ...mapping, "Student Number": -1 },
      [],
      [],
      [],
      false,
      "pending-drafts",
      "term",
    ).errors.length,
  ).toBeGreaterThan(0);
  expect(run({ ...book(), rows: [] }).errors).toContain("No student rows to import.");
  const b = book();
  b.rows.pop();
  expect(run(b).errors.some((e) => e.includes("2–3"))).toBe(true);
});

it("requires explicit transfer consent, retains remaining members and blocks historical transfers",()=>{
 const initial=run(),student=initial.accounts.find(a=>a.role==="Student")!;
 const source={id:"source",projectNumber:"SOURCE",termId:"term",title:"Source",status:"DRAFT",studentIds:[student.id,"remaining-a","remaining-b"],supervisorIds:[initial.accounts[0].id]};
 const blocked=run(book(),initial.accounts,[source]);expect(blocked.errors.some(e=>e.startsWith("Confirm transfer"))).toBe(true);
 const accepted=run(book(),initial.accounts,[source],[],true);expect(accepted.errors).toEqual([]);
 expect(accepted.groups.find(g=>g.id==="source")!.studentIds).toEqual(["remaining-a","remaining-b"]);
 expect(run(book(),initial.accounts,[{...source,status:"COMPLETED"}],[],true).errors).toContain("Cannot transfer from a completed project.");
});
it("rejects historical project edits, conflicting names, roles, emails and supervisor overload",()=>{
 const initial=run();const old={...initial.groups[0],status:"COMPLETED",title:"Saved title"};
 const changed=book();changed.rows[1].values[1]="Another title";
 const conflicts=run(changed,initial.accounts,[old]);
 expect(conflicts.rows.flatMap(r=>r.errors)).toEqual(expect.arrayContaining(["Historical project cannot be changed by import.","Project title conflicts with saved data.","Inconsistent project title."]));
 const invalid=initial.accounts.map(a=>a.role==="Student"?{...a,role:"Supervisor",status:"DISABLED"}:a);
 expect(run(book(),invalid).rows.some(r=>r.errors.some(e=>e.includes("cannot be assigned")))).toBe(true);
 const email=book();email.rows[1].values[4]=email.rows[0].values[4];
 expect(run(email).rows[1].errors.some(e=>e.includes("belongs to another account"))).toBe(true);
 const groups=Array.from({length:4},(_,i)=>({id:"g"+i,projectNumber:"G"+i,status:"DRAFT",studentIds:["x"+i,"y"+i],supervisorIds:[initial.accounts[0].id]}));
 expect(run(book(),initial.accounts,groups).errors).toContain("Supervisor capacity is four projects per term.");
});
it("rejects incomplete rows and repeated students across projects",()=>{
 const missing=book();missing.rows[0].values=[];
 expect(run(missing).rows[0].errors).toContain("Invalid project number or title.");
 const repeated=book();repeated.rows[1].values[0]="P2";repeated.rows[1].values[5]=repeated.rows[0].values[5];repeated.rows[1].values[6]=repeated.rows[0].values[6];repeated.rows[1].values[7]=repeated.rows[0].values[7];
 expect(run(repeated).rows[1].errors).toContain("Student appears in different projects in this workbook.");
});
