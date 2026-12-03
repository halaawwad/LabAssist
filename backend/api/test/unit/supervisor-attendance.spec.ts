import { ForbiddenException } from "@nestjs/common";
import { Role } from "../../src/common/security/identity";
import { SupervisorAttendanceService } from "../../src/workshop-attendance/supervisor-attendance.service";

describe("supervisor attendance access", () => {
  it("rejects non-supervisors before querying", async () => {
    const query = jest.fn();
    const service = new SupervisorAttendanceService({ $queryRaw: query } as never);
    await expect(service.read({ id: "x", role: Role.STUDENT } as never)).rejects.toBeInstanceOf(ForbiddenException);
    expect(query).not.toHaveBeenCalled();
  });
  it("filters on the individual membership and confirmed days", async () => {
    const query = jest.fn().mockResolvedValue([]);
    const service = new SupervisorAttendanceService({ $queryRaw: query } as never);
    await expect(service.read({ id: "supervisor", role: Role.SUPERVISOR } as never)).resolves.toEqual([]);
    const [sql, id] = query.mock.calls[0];
    expect(sql.join("?")).toContain("m.supervisor_id=?::uuid");
    expect(sql.join("?")).toContain("c.confirmed");
    expect(id).toBe("supervisor");
  });
  it("limits unresolved assignment reports to workshop managers and department heads", async () => {
    const query = jest.fn().mockResolvedValue([]);
    const service = new SupervisorAttendanceService({ $queryRaw: query } as never);
    await expect(service.unresolved({ id: "x", role: Role.SUPERVISOR } as never)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.unresolved({ id: "x", role: Role.WORKSHOP_MANAGER } as never)).resolves.toEqual([]);
    await expect(service.unresolved({ id: "x", role: Role.DEPARTMENT_HEAD } as never)).resolves.toEqual([]);
  });
});
