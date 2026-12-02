import { DepartmentProjectService } from "../../src/project-work/department-project.controller";

describe("individual project supervision validation", () => {
  const students = ["student-1", "student-2", "student-3"];
  const supervisors = ["supervisor-1", "supervisor-2", "supervisor-3"];
  const actor = { id: "head" } as never;
  const stop = new Error("transaction reached");
  const service = new DepartmentProjectService({ $transaction: jest.fn().mockRejectedValue(stop) } as never);
  const input = { title: "", projectNumber: "1", termId: "term", studentIds: students, supervisorIds: supervisors, confirmedTransfer: false };
  it("accepts a single supervisor for all students", async () => {
    await expect(service.save(actor, { ...input, supervisorIds: [supervisors[0]!] })).rejects.toBe(stop);
  });
  it("accepts two supervisors in a 2+1 distribution", async () => {
    await expect(service.save(actor, { ...input, studentSupervisors: students.map((studentId, index) => ({ studentId, supervisorId: supervisors[index === 2 ? 1 : 0]! })) })).rejects.toBe(stop);
  });
  it("accepts two students with different supervisors", async () => {
    await expect(service.save(actor, { ...input, studentIds: students.slice(0, 2), studentSupervisors: students.slice(0, 2).map((studentId, index) => ({ studentId, supervisorId: supervisors[index]! })) })).rejects.toBe(stop);
  });
  it.each([
    [],
    [{ studentId: students[0]!, supervisorId: supervisors[0]! }, { studentId: students[0]!, supervisorId: supervisors[0]! }, { studentId: students[2]!, supervisorId: supervisors[0]! }],
    students.map((studentId) => ({ studentId, supervisorId: "outside-project" })),
    students.map((studentId, index) => ({ studentId, supervisorId: supervisors[index]! })),
  ].map((studentSupervisors) => ({ studentSupervisors })))("rejects missing, duplicate, foreign or excessive assignments", async ({ studentSupervisors }) => {
    await expect(service.save(actor, { ...input, studentSupervisors })).rejects.toMatchObject({ status: 400 });
  });
});
