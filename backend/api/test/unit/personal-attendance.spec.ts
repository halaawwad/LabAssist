import { ForbiddenException } from "@nestjs/common";
import { PersonalAttendanceService } from "../../src/workshop-attendance/personal-attendance.service";
import type { Database } from "../../src/database/database.service";
import type { Actor } from "../../src/common/security/identity";

describe("personal workshop attendance", () => {
  const actor = { id: "10000000-0000-4000-8000-000000000001", role: "STUDENT" } as Actor;
  it("queries only the signed-in student and returns their records", async () => {
    const terms = [{ termId: "term", name: "Term", startsOn: "2026-01-01", endsOn: null, days: [] }];
    const query = jest.fn().mockResolvedValue([{ terms }]);
    const service = new PersonalAttendanceService({ $queryRaw: query } as unknown as Database);
    expect(await service.read(actor)).toEqual(terms);
    expect(query.mock.calls[0].slice(1)).toEqual([actor.id, actor.id]);
  });
  it("returns an empty list for no rows", async () => {
    const service = new PersonalAttendanceService({ $queryRaw: jest.fn().mockResolvedValue([]) } as unknown as Database);
    expect(await service.read(actor)).toEqual([]);
  });
  it("rejects all non-student roles before querying", async () => {
    const query = jest.fn();
    const service = new PersonalAttendanceService({ $queryRaw: query } as unknown as Database);
    for (const role of ["SUPERVISOR", "WORKSHOP_MANAGER", "DEPARTMENT_HEAD"] as const)
      await expect(service.read({ ...actor, role })).rejects.toBeInstanceOf(ForbiddenException);
    expect(query).not.toHaveBeenCalled();
  });
  it("returns only the signed-in student's attendance notices", async () => {
    const query = jest.fn().mockResolvedValue([{ id: "notice" }]);
    const service = new PersonalAttendanceService({ $queryRaw: query } as unknown as Database);
    expect(await service.notices(actor)).toEqual([{ id: "notice" }]);
    expect(query.mock.calls[0].slice(1)).toEqual([actor.id]);
    await expect(service.notices({ ...actor, role: "WORKSHOP_MANAGER" })).rejects.toBeInstanceOf(ForbiddenException);
  });
});
