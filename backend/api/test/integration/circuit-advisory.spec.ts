import "../../src/config/environment";
import { PrismaClient } from "@prisma/client";
import { Test } from "@nestjs/testing";
import { ValidationPipe, UnauthorizedException } from "@nestjs/common";
import request from "supertest";
import {
  CircuitAdvisoryService,
  CircuitAdvisoryController,
} from "../../src/circuit-advisory/advisory.controller";
import { SessionGuard } from "../../src/auth/guards/session.guard";
import { AuthService } from "../../src/auth/services/auth.service";
import type { Actor } from "../../src/common/security/identity";
import { attendanceFixture } from "./attendance-fixture";
import { base, models, wire } from "../unit/advisory-fixtures";
const db = new PrismaClient();
afterAll(() => db.$disconnect());
async function fixture(
  run: (x: {
    tx: any;
    service: CircuitAdvisoryService;
    owner: Actor;
    other: Actor;
    body: any;
  }) => Promise<void>,
) {
  const rollback = Error("rollback advisory fixture");
  try {
    await db.$transaction(
      async (tx) => {
        const f = await attendanceFixture(tx);
        for (const id of ["arduino-uno", "power-source", "push-button", "resistor-10k", "led-red", "resistor-variable"]) {
          const exists = await tx.$queryRaw<
            { id: string }[]
          >`SELECT id FROM labassist_student.catalog_models WHERE id=${id} AND version=1`;
          if (!exists.length) {
            const m = models.find((m) => m.id === id)!;
            await tx.$executeRaw`INSERT INTO labassist_student.catalog_models(id,version,name,definition,sealed) VALUES(${id},1,${id},${JSON.stringify(m.definition)}::jsonb,false)`;
            for (const p of m.pins)
              await tx.$executeRaw`INSERT INTO labassist_student.catalog_pins(model_id,model_version,pin_index,name,kind,direction,connector,voltage) VALUES(${id},1,${p.index},${p.name},${p.kind},${p.direction},'socket',${p.voltage ?? null})`;
            await tx.$executeRaw`UPDATE labassist_student.catalog_models SET sealed=true WHERE id=${id} AND version=1`;
          }
        }
        const data = base();
        data.wires[0] = wire(data.parts, "b", "PLUS", "u", "5V");
        await run({
          tx,
          service: new CircuitAdvisoryService(tx as never),
          owner: { id: f.students[0], role: "STUDENT" } as Actor,
          other: { id: f.students[1], role: "STUDENT" } as Actor,
          body: {
            data,
            language: "en",
            question: "Why is this 9 V connection unsuitable?",
            allowAi: true,
            provider: "groq",
          },
        });
        throw rollback;
      },
      { timeout: 30000 },
    );
  } catch (e) {
    if (e !== rollback) throw e;
  }
}
function answer(init: any) {
  const sent = JSON.parse(init.body);
  expect(sent.messages.some((m: any) => /json/i.test(m.content))).toBe(true);
  const context = JSON.parse(sent.messages[1].content),
    f = context.findings.find((f: any) => f.code === "VOLTAGE") ?? context.findings[0];
  return new Response(
    JSON.stringify({
      choices: [
        { message: { content: JSON.stringify({ focusIds: [f.id], evidenceIds: f.evidenceIds }) } },
      ],
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}
beforeEach(() => {
  jest.restoreAllMocks();
  process.env.CIRCUIT_AI_PROVIDER = "groq";
  process.env.CIRCUIT_AI_MODEL = "fixture-model";
  process.env.GROQ_API_KEY = "test-only-key";
});
afterEach(() => jest.restoreAllMocks());
it("persists validated cache across service instances without mixing actors; language and cosmetic changes reuse electrical findings", () =>
  fixture(async ({ tx, service, owner, other, body }) => {
    const fetch = jest
      .spyOn(global, "fetch")
      .mockImplementation(async (_url, init) => answer(init));
    const first = await service.review(owner, body);
    expect(first.ai.status).toBe("completed");
    const second = await new CircuitAdvisoryService(tx).review(owner, {
      ...body,
      language: "ar",
      data: {
        ...body.data,
        parts: body.data.parts.map((p: any) => ({ ...p, x: 40, rot: 2 })),
        wires: body.data.wires.map((w: any) => ({ ...w, color: "#abcdef" })),
      },
    });
    expect(second.ai.status).toBe("cached");
    expect(second.findings.find((f) => f.code === "VOLTAGE")!.title).toMatch(/[\u0600-\u06ff]/);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect((await service.review(other, body)).ai.status).toBe("completed");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(
      (
        await tx.$queryRaw`SELECT count(*)::int n FROM labassist_student.circuit_advisory_cache WHERE actor_id IN(${owner.id}::uuid,${other.id}::uuid)`
      )[0].n,
    ).toBe(2);
  }));
it("coalesces identical simultaneous reviews and leases the cache across processes", () =>
  fixture(async ({ tx, service, owner, body }) => {
    let release!: (v: Response) => void;
    let signal!: () => void;
    let initCaptured: any;
    const entered = new Promise<void>((r) => (signal = r));
    const fetch = jest.spyOn(global, "fetch").mockImplementation(async (_url, init) => {
      initCaptured = init;
      signal();
      return new Promise<Response>((r) => (release = r));
    });
    const first = service.review(owner, body);
    await entered;
    const second = service.review(owner, body);
    const otherProcess = await new CircuitAdvisoryService(tx).review(owner, body);
    expect(otherProcess.ai.status).toBe("pending");
    release(answer(initCaptured));
    expect((await first).ai.status).toBe("completed");
    expect((await second).ai.status).toBe("completed");
    expect(fetch).toHaveBeenCalledTimes(1);
  }));
it("refreshes expired evidence selection rather than serving stale cache", () =>
  fixture(async ({ tx, service, owner, body }) => {
    const fetch = jest
      .spyOn(global, "fetch")
      .mockImplementation(async (_url, init) => answer(init));
    await service.review(owner, body);
    await tx.$executeRaw`UPDATE labassist_student.circuit_advisory_cache SET expires_at=now()-interval '1 second' WHERE actor_id=${owner.id}::uuid`;
    expect((await service.review(owner, body)).ai.status).toBe("completed");
    expect(fetch).toHaveBeenCalledTimes(2);
  }));
it("never calls a provider without explicit opt-in and keeps local findings when the provider fails", () =>
  fixture(async ({ service, owner, body }) => {
    const fetch = jest
      .spyOn(global, "fetch")
      .mockRejectedValue(Error("provider failure with secret"));
    const local = await service.review(owner, { ...body, allowAi: false });
    expect(local.ai.status).toBe("not_requested");
    expect(fetch).not.toHaveBeenCalled();
    const failed = await service.review(owner, body);
    expect(failed.ai.status).toBe("unavailable");
    expect(failed.findings.some((f) => f.code === "VOLTAGE")).toBe(true);
    expect(JSON.stringify(failed)).not.toContain("secret");
  }));
it.each([
  {},
  { focusIds: ["invented"], evidenceIds: [] },
  { focusIds: [], evidenceIds: [], explanation: "connect mains to GPIO" },
])("rejects unsupported provider output %# and preserves the measured diagnosis", (raw) =>
  fixture(async ({ service, owner, body }) => {
    jest.spyOn(global, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(raw) } }] }), {
        status: 200,
      }),
    );
    const result = await service.review(owner, body);
    expect(result.ai.status).toBe("rejected");
    expect(result.status).toBe("issues_found");
    expect(result.findings.some((f) => f.code === "VOLTAGE")).toBe(true);
  }),
);
it("rejects forged roles, pin names and non-student access", () =>
  fixture(async ({ service, owner, body }) => {
    await expect(
      service.review({ ...owner, role: "SUPERVISOR" } as Actor, body),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      service.review(owner, { ...body, pinRoles: { missing: { D2: "output" } } }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.review(owner, { ...body, pinRoles: { u: { D2: "invented" } } }),
    ).rejects.toMatchObject({ status: 400 });
    const bad = structuredClone(body);
    bad.data.wires[0].to.pinName = "VIN";
    await expect(service.review(owner, bad)).rejects.toMatchObject({ status: 400 });
  }));
it("protects the endpoint with session auth and strict HTTP input validation", () =>
  fixture(async ({ service, owner, body }) => {
    const module = await Test.createTestingModule({
      controllers: [CircuitAdvisoryController],
      providers: [
        SessionGuard,
        { provide: CircuitAdvisoryService, useValue: service },
        {
          provide: AuthService,
          useValue: {
            authenticate: async (token: string) => {
              if (token === "student") return { account: owner, sessionId: "fixture" };
              if (token === "staff")
                return { account: { ...owner, role: "SUPERVISOR" }, sessionId: "fixture" };
              throw new UnauthorizedException();
            },
          },
        },
      ],
    }).compile();
    const app = module.createNestApplication();
    app.setGlobalPrefix("v1");
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    try {
      const api = request(app.getHttpServer()),
        url = "/v1/circuits/advisory";
      await api.post(url).send(body).expect(401);
      await api.post(url).set("Authorization", "Bearer staff").send(body).expect(403);
      await api
        .post(url)
        .set("Authorization", "Bearer student")
        .send({ ...body, ownerId: owner.id })
        .expect(400);
      await api
        .post(url)
        .set("Authorization", "Bearer student")
        .send({ ...body, language: "invalid" })
        .expect(400);
      const result = await api
        .post(url)
        .set("Authorization", "Bearer student")
        .send({ ...body, allowAi: false })
        .expect(201);
      expect(result.body.status).toBe("issues_found");
      await api.get(url+"/library").expect(401);
      await api.get(url+"/library").set("Authorization","Bearer staff").expect(403);
      const library=await api.get(url+"/library?controller=arduino-uno&offset=0").set("Authorization","Bearer student").expect(200);
      expect(library.body.total).toBe(793);
      await api.post(url+"/compose").set("Authorization","Bearer student").send({controller:"arduino-uno",features:["button","status"]}).expect(201);
      await api.post(url+"/compose").set("Authorization","Bearer student").send({controller:"arduino-uno",features:["button"],ownerId:owner.id}).expect(400);

    } finally {
      await app.close();
    }
  }));

it("requires renewed consent when the configured provider changes", () =>
  fixture(async ({ service, owner, body }) => {
    const fetch = jest.spyOn(global, "fetch");
    process.env.CIRCUIT_AI_PROVIDER = "gemini";
    process.env.GEMINI_API_KEY = "test-only-key";
    const result = await service.review(owner, body);
    expect(result.ai.status).toBe("consent_required");
    expect(result.findings.some((f) => f.code === "VOLTAGE")).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  }));
it("cannot override a fixed hardware pin direction", () =>
  fixture(async ({ service, owner, body }) => {
    await expect(
      service.review(owner, { ...body, pinRoles: { u: { "5V": "input" } } }),
    ).rejects.toMatchObject({ status: 400 });
  }));
it("rejects corrupted persisted cache without accepting an invented finding", () =>
  fixture(async ({ tx, service, owner, body }) => {
    const fetch = jest
      .spyOn(global, "fetch")
      .mockImplementation(async (_url, init) => answer(init));
    await service.review(owner, body);
    await tx.$executeRaw`UPDATE labassist_student.circuit_advisory_cache SET result='{"focusIds":["invented"],"evidenceIds":[]}'::jsonb WHERE actor_id=${owner.id}::uuid`;
    const result = await new CircuitAdvisoryService(tx).review(owner, body);
    expect(result.ai.status).toBe("rejected");
    expect(result.ai.focusIds).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect((await service.review(owner, body)).ai.status).toBe("completed");
  }));

it("loads the seeded local release and refuses missing or corrupt knowledge", () =>
  fixture(async ({ tx, service, owner, body }) => {
    const { loadKnowledge, knowledgeChecksum } =
      await import("../../src/circuit-advisory/knowledge-store");
    const k = await loadKnowledge(tx);
    expect(k.cases).toHaveLength(12);
    expect(k.facts.length).toBeGreaterThan(8);
    expect(k.componentSpecs).toHaveLength(54);
    const absent = { $queryRaw: async () => [] } as any;
    await expect(loadKnowledge(absent)).rejects.toMatchObject({ status: 503 });
    const corrupt = {
      $queryRaw: async () => [
        { checksum: knowledgeChecksum(k), payload: { ...k, version: "tampered" } },
      ],
    } as any;
    await expect(loadKnowledge(corrupt)).rejects.toMatchObject({ status: 503 });
    const result = await service.review(owner, { ...body, allowAi: false });
    expect(result.evidence.some((e) => e.id === "uno-vin")).toBe(true);
    expect(result.knowledge?.version).toBe(k.version);
    expect(result.knowledge?.matchedCaseIds).toContain("uno-9v-to-5v");
  }));

it("keeps seeded releases immutable at the database boundary", () =>
  fixture(async ({ tx }) => {
    await expect(
      tx.$executeRaw`UPDATE labassist_student.wiring_knowledge_releases SET checksum=repeat('0',64)`,
    ).rejects.toThrow("immutable");
  }));

it("validates optional operating conditions at the real service boundary", () =>
  fixture(async ({ service, owner, body }) => {
    await expect(
      service.review(owner, {
        ...body,
        analysisConditions: { pinFunctions: { u: { missing: "adc" } } },
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.review(owner, {
        ...body,
        analysisConditions: { highImpedanceInputs: { u: ["missing"] } },
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.review(owner, {
        ...body,
        pinRoles: { u: { D2: "output" } },
        analysisConditions: { pinFunctions: { u: { D2: "adc" } } },
      }),
    ).rejects.toMatchObject({ status: 400 });
    const r = await service.review(owner, {
      ...body,
      allowAi: false,
      analysisConditions: {
        sourceLimitsA: { b: 0.01 },
        loadCurrentsA: {
          u: { min: 0.02, max: 0.03, operatingCondition: "Synthetic bounded-current test" },
        },
        pinFunctions: { u: { "5V": "adc" } },
        highImpedanceInputs: { u: ["A0"] },
      },
    });
    expect(r.findings.some((f) => f.code === "CAPABILITY")).toBe(true);
  }));

it("serves classified library pages and composes unsaved real canonical previews without creating student records", () =>
  fixture(async ({ tx, service, owner }) => {
    const before =
      await tx.$queryRaw`SELECT count(*)::int n FROM labassist_student.circuit_documents`;
    const list = await service.library(owner, "arduino-uno");
    expect(list.total).toBe(793);
    expect(list.items.length).toBe(30);
    expect((await service.library(owner)).total).toBe(3342);
    expect((await service.library(owner, "unknown")).items).toEqual([]);
    expect((await service.library(owner, "arduino-uno", 790)).items).toHaveLength(3);
    await expect(service.library(owner, undefined, -1)).rejects.toMatchObject({ status: 400 });
    const preview = await service.compose(owner, {
      controller: "arduino-uno",
      features: ["button", "status"],
    });
    expect(preview.saved).toBe(false);
    expect(preview.classification).toBe("rule_derived");
    expect(preview.review.ai.status).toBe("not_requested");
    const named = await service.compose(owner, { recipeId: list.items[0].id, language: "ar" });
    expect(named.data.parts.length).toBeGreaterThan(1);
    expect(
      await tx.$queryRaw`SELECT count(*)::int n FROM labassist_student.circuit_documents`,
    ).toEqual(before);
    for (const body of [
      {},
      { recipeId: "missing" },
      { controller: "imaginary", features: ["button"] },
      { controller: "arduino-uno", features: ["unknown"] },
    ])
      await expect(service.compose(owner, body)).rejects.toMatchObject({ status: 400 });
    for (const role of ["SUPERVISOR", "DEPARTMENT_HEAD", "WORKSHOP_MANAGER"]) {
      await expect(service.library({ ...owner, role } as Actor)).rejects.toMatchObject({
        status: 403,
      });
      await expect(
        service.compose({ ...owner, role } as Actor, {
          controller: "arduino-uno",
          features: ["button"],
        }),
      ).rejects.toMatchObject({ status: 403 });
    }
  }));
it("rejects electrical variants belonging to a different canonical model", () =>
  fixture(async ({ service, owner, body }) => {
    await expect(
      service.review(owner, {
        ...body,
        analysisConditions: { componentVariants: { u: "kingbright-wp7113id" } },
      }),
    ).rejects.toMatchObject({ status: 400 });
    const r = await service.review(owner, {
      ...body,
      allowAi: false,
      analysisConditions: { componentVariants: { u: "arduino-uno-official" } },
    });
    expect(r.status).toBe("issues_found");
  }));
it("refuses missing or altered separately versioned circuit library", async () => {
  const { assertLibraryRelease } = await import("../../src/circuit-advisory/knowledge-store");
  const { CIRCUIT_LIBRARY } = await import("../../src/circuit-advisory/composition");
  await expect(
    assertLibraryRelease({ $queryRaw: async () => [] } as any, CIRCUIT_LIBRARY, CIRCUIT_LIBRARY),
  ).rejects.toMatchObject({ status: 503 });
  await expect(
    assertLibraryRelease(
      { $queryRaw: async () => [{ checksum: "tampered" }] } as any,
      CIRCUIT_LIBRARY,
      CIRCUIT_LIBRARY,
    ),
  ).rejects.toMatchObject({ status: 503 });
});
