import { BadRequestException, ConflictException, ForbiddenException } from "@nestjs/common";
import { ManagerAttendanceService } from "../../src/workshop-attendance/manager-attendance.service";
import type { Database } from "../../src/database/database.service";
import type { Actor } from "../../src/common/security/identity";

describe("manager attendance service", () => {
  const actor = { id: "10000000-0000-4000-8000-000000000001", role: "WORKSHOP_MANAGER" } as Actor;
  const term = { id: "term", name: "Term", startsOn: "2026-11-01", endsOn: "2026-12-31" };
  const setup = () => { const query = jest.fn(); return { query, service: new ManagerAttendanceService({ $queryRaw: query } as unknown as Database) }; };
  it("rejects non-managers on every operation", async () => {
    const { service, query } = setup(); const student = { ...actor, role: "STUDENT" as const };
    await expect(service.terms(student)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.day(student, "term", "2026-12-01")).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.history(student, "term", "s")).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.save(student, "term", "2026-12-01", "s", -1, "PRESENT")).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.confirm(student, "term", "2026-12-01", 0, "r")).rejects.toBeInstanceOf(ForbiddenException);
    expect(query).not.toHaveBeenCalled();
  });
  it("limits individual history to an active semester", async () => {
    const { service, query } = setup();
    query.mockResolvedValueOnce([]);
    await expect(service.history(actor, "term", "s")).rejects.toBeInstanceOf(BadRequestException);
    query.mockResolvedValueOnce([term]).mockResolvedValueOnce([{ day: "2026-12-01", status: "PRESENT", revision: 0 }]);
    expect(await service.history(actor, "term", "s")).toEqual([{ day: "2026-12-01", status: "PRESENT", revision: 0 }]);
  });
  it("checks weekdays and active term before reading", async () => {
    const { service, query } = setup();
    await expect(service.day(actor, "term", "2026-12-05")).rejects.toBeInstanceOf(BadRequestException);
    query.mockResolvedValueOnce([]);
    await expect(service.day(actor, "term", "2026-12-01")).rejects.toBeInstanceOf(BadRequestException);
    query.mockResolvedValueOnce([term]);
    await expect(service.day(actor, "term", "2027-01-04")).rejects.toBeInstanceOf(BadRequestException);
    query.mockResolvedValueOnce([term]).mockResolvedValueOnce([{ students: [] }]);
    expect(await service.day(actor, "term", "2026-12-01")).toEqual({ students: [] });
  });
  it("calls database functions and translates conflicts and validation errors", async () => {
    const { service, query } = setup();
    query.mockResolvedValueOnce([{ revision: 0 }]).mockResolvedValueOnce([{ revision: 1 }]);
    expect(await service.save(actor, "term", "2026-12-01", "s", -1, "ABSENT")).toEqual([{ revision: 0 }]);
    expect(await service.confirm(actor, "term", "2026-12-01", 1, "r")).toEqual([{ revision: 1 }]);
    query.mockRejectedValueOnce({ meta: { message: "Revision conflict" } });
    await expect(service.save(actor, "term", "2026-12-01", "s", 0, "PRESENT")).rejects.toBeInstanceOf(ConflictException);
    query.mockRejectedValueOnce({ meta: { message: "decisions are required" } });
    await expect(service.confirm(actor, "term", "2026-12-01", 1, "r")).rejects.toBeInstanceOf(BadRequestException);
    const error = new Error("unexpected"); query.mockRejectedValueOnce(error);
    await expect(service.confirm(actor, "term", "2026-12-01", 1, "r")).rejects.toBe(error);
  });
});
