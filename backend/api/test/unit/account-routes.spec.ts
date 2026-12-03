import "reflect-metadata";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AccountsController } from "../../src/accounts/controllers/accounts.controller";
import { AccountsService } from "../../src/accounts/services/accounts.service";
import { SessionGuard } from "../../src/auth/guards/session.guard";
import { DepartmentGuard } from "../../src/common/guards/department.guard";

describe("Account access policy routes", () => {
  let app: any;
  const id = "11111111-1111-4111-8111-111111111111";
  const service = {
    list: jest.fn().mockResolvedValue([{ id, status: "DISABLED" }]),
    rename: jest.fn().mockResolvedValue({ ok: true }),
  };
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [AccountsController],
      providers: [{ provide: AccountsService, useValue: service }],
    })
      .overrideGuard(SessionGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(DepartmentGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = module.createNestApplication();
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
  });

  it.each(["ACTIVE", "DISABLED"])("does not expose a status change to %s", async (status) => {
    await request(app.getHttpServer()).patch(`/accounts/${id}/status`).send({ status }).expect(404);
    expect(service.rename).not.toHaveBeenCalled();
  });
  it("keeps historical disabled records visible without changing them", async () => {
    const response = await request(app.getHttpServer()).get("/accounts").expect(200);
    expect(response.body).toEqual([{ id, status: "DISABLED" }]);
  });
  it("retains the account name update route", async () => {
    await request(app.getHttpServer())
      .patch(`/accounts/${id}`)
      .send({ fullName: "Updated name" })
      .expect(200);
    expect(service.rename).toHaveBeenCalledWith(id, "Updated name", undefined);
  });
});

import { Prisma } from "@prisma/client";
import { AccountsRepository } from "../../src/accounts/repositories/accounts.repository";
describe("Unused account deletion preserves linked history", () => {
  const head = { id: "head", role: "DEPARTMENT_HEAD" } as any;
  const setup = (rows: any[] = []) => {
    const tx = { $queryRaw: jest.fn().mockResolvedValue(rows), $executeRaw: jest.fn() },
      repo = { transaction: (fn: any) => fn(tx), removeUnused: jest.fn().mockResolvedValue(rows) };
    return { tx, repo, service: new AccountsService(repo as any, {} as any) };
  };
  it("only deletes through a head-owned route", async () => {
    const service = { removeUnused: jest.fn().mockResolvedValue({ ok: true }) };
    const controller = new AccountsController(service as any);
    expect(await controller.remove(idForDelete(), { actor: head } as any)).toEqual({ ok: true });
    expect(service.removeUnused).toHaveBeenCalledWith(idForDelete(), head);
  });
  it("audits a successful removal inside the same transaction", async () => {
    const { service, tx } = setup([{ id: "unused" }]);
    expect(await service.removeUnused("unused", head)).toEqual({ ok: true });
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
  });
  it("does not audit a protected or absent account", async () => {
    const { service, tx } = setup();
    await expect(service.removeUnused("missing", head)).rejects.toMatchObject({ status: 404 });
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
  it.each([{ code: "P2003" }, { code: "P2010", meta: { code: "23503" } }])(
    "maps referenced records to conflict %#",
    async (data) => {
      const { service, repo } = setup();
      repo.removeUnused.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError("linked", { clientVersion: "test", ...data }),
      );
      await expect(service.removeUnused("linked", head)).rejects.toMatchObject({ status: 409 });
    },
  );
  it.each([
    Error("offline"),
    new Prisma.PrismaClientKnownRequestError("other", { code: "P2010", clientVersion: "test" }),
    new Prisma.PrismaClientKnownRequestError("other", {
      code: "P2010",
      clientVersion: "test",
      meta: { code: "99999" },
    }),
  ])("does not disguise infrastructure failures %#", async (error) => {
    const { service, repo } = setup();
    repo.removeUnused.mockRejectedValue(error);
    await expect(service.removeUnused("unused", head)).rejects.toBe(error);
  });
  it("repository excludes the department head without cascading deletes", async () => {
    const tx = { $queryRaw: jest.fn().mockResolvedValue([]) };
    const repo = new AccountsRepository({} as any);
    await repo.removeUnused("head", tx as any);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect((tx.$queryRaw.mock.calls[0][0] as any).join("")).toContain("role<>'DEPARTMENT_HEAD'");
  });
  function idForDelete() {
    return "11111111-1111-4111-8111-111111111111";
  }
});
