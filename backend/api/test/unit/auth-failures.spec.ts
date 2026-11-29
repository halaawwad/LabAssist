import { HttpException } from "@nestjs/common";
import { ApiErrors } from "../../src/common/filters/api-errors.filter";
import { identity, Role } from "../../src/common/security/identity";
import { AccountsService } from "../../src/accounts/services/accounts.service";

describe("Sprint 1 safe failure contracts", () => {
  it.each<[unknown, number, string]>([
    [new HttpException("Explicit message", 422), 422, "Explicit message"],
    [new HttpException({ message: "Validation failed" }, 400), 400, "Validation failed"],
    [{ meta: { code: "23505", secret: "hidden" } }, 409, "Account identity"],
    [{ code: "P2002" }, 409, "Account identity"],
    ...["P0001", "23514", "23503"].map((code): [unknown, number, string] => [
      { meta: { code } },
      400,
      "The account action",
    ]),
    [new Error("private database credentials"), 500, "The request could not"],
    [null, 500, "The request could not"],
    [{ meta: {} }, 500, "The request could not"],
  ])("returns a safe response for error %#", (error, status, message) => {
    const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const host = {
      switchToHttp: () => ({
        getResponse: () => response,
        getRequest: () => ({ requestId: "request-test" }),
      }),
    };
    new ApiErrors().catch(error, host as never);
    expect(response.status).toHaveBeenCalledWith(status);
    const body = response.json.mock.calls[0][0];
    expect(body.requestId).toBe("request-test");
    expect(body.message).toContain(message);
    expect(JSON.stringify(body)).not.toContain("private database");
    expect(JSON.stringify(body)).not.toContain("hidden");
  });
  it.each([
    { role: Role.STUDENT, fullName: " ", universityNumber: "12345678" },
    { role: Role.STUDENT, fullName: "x".repeat(161), universityNumber: "12345678" },
    { role: Role.STUDENT, fullName: "Student" },
    {
      role: Role.STUDENT,
      fullName: "Student",
      universityNumber: "12345678",
      employeeNumber: "1234",
    },
    {
      role: Role.SUPERVISOR,
      fullName: "Staff",
      employeeNumber: "1234",
      universityNumber: "12345678",
      email: "staff@najah.edu",
    },
    { role: Role.SUPERVISOR, fullName: "Staff", employeeNumber: "1234" },
    { role: Role.WORKSHOP_MANAGER, fullName: "Staff", email: "staff@najah.edu" },
  ])("rejects conflicting or absent identity fields %#", (input) =>
    expect(() => identity(input)).toThrow(),
  );
  it("accepts a matching student email after normalization", () => {
    expect(
      identity({
        role: Role.STUDENT,
        fullName: "Student",
        universityNumber: "12345678",
        email: " S12345678@STU.NAJAH.EDU ",
      }),
    ).toMatchObject({ email: "s12345678@stu.najah.edu" });
  });
  it("does not resend invitations to accounts that are no longer pending", async () => {
    const repository = {
      transaction: async (fn: any) => fn({}),
      lockPendingAccount: jest.fn().mockResolvedValue([]),
    };
    const mail = { flush: jest.fn(), enqueue: jest.fn() };
    const service = new AccountsService(repository as never, mail as never);
    await expect(service.resend("missing", { id: "head" } as never)).rejects.toThrow(
      "Pending account required",
    );
    expect(mail.flush).not.toHaveBeenCalled();
    expect(mail.enqueue).not.toHaveBeenCalled();
  });
});
