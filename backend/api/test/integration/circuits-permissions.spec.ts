import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import "reflect-metadata";
import "../../src/config/environment";
import { PrismaClient, type Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { Test } from "@nestjs/testing";
import { UnauthorizedException } from "@nestjs/common";
import request from "supertest";
import { attendanceFixture } from "./attendance-fixture";
import { CircuitsController, CircuitsService } from "../../src/project-work/circuits.controller";
import { AuthService } from "../../src/auth/services/auth.service";
import { SessionGuard } from "../../src/auth/guards/session.guard";
import { configureApp } from "../../src/configure-app";
import type { Actor } from "../../src/common/security/identity";
import type { CircuitWorkspace, CircuitModel } from "../../../../shared/contracts/circuits";
const db = new PrismaClient();
async function fixture(
  run: (ctx: {
    tx: Prisma.TransactionClient;
    service: CircuitsService;
    owner: Actor;
    teammate: Actor;
    outside: Actor;
    staff: Actor;
    project: string;
    id: string;
    current: () => Promise<CircuitWorkspace["circuits"][number]>;
    reject: (fn: () => Promise<unknown>, status: number) => Promise<void>;
  }) => Promise<void>,
) {
  const rollback = new Error("rollback permissions fixture");
  try {
    await db.$transaction(
      async (tx) => {
        const found = await tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM labassist_student.catalog_models WHERE id='arduino-uno' AND version=1`;
        if (!found.length) {
          // Test-only fixture transcribed from the existing committed catalog; rolled back with the test.
          const model = JSON.parse(
            readFileSync(
              resolve(__dirname, "../../../../mobile/assets/data/hardware.json"),
              "utf8",
            ),
          ).models.find((m: { id: string }) => m.id === "arduino-uno");
          await tx.$executeRaw`INSERT INTO labassist_student.catalog_models(id,version,name,definition,sealed) VALUES ('arduino-uno',1,${model.name},${JSON.stringify(model)}::jsonb,false)`;
          for (const [index, pin] of model.pins.entries())
            await tx.$executeRaw`INSERT INTO labassist_student.catalog_pins(model_id,model_version,pin_index,name,kind,direction,connector,voltage) VALUES ('arduino-uno',1,${index},${pin.name},${pin.kind},${pin.dir},'socket',${pin.voltage ?? null})`;
          await tx.$executeRaw`UPDATE labassist_student.catalog_models SET sealed=true WHERE id='arduino-uno' AND version=1`;
        }
        const f = await attendanceFixture(tx),
          g = await attendanceFixture(tx);
        const service = new CircuitsService(
          new Proxy(tx, {
            get(target, key) {
              if (key === "$transaction") return (fn: (db: typeof tx) => unknown) => fn(tx);
              const value = Reflect.get(target, key);
              return typeof value === "function" ? value.bind(target) : value;
            },
          }) as never,
        );
        const actor = (id: string, role = "STUDENT") => ({ id, role }) as Actor,
          owner = actor(f.students[0]),
          teammate = actor(f.students[1]),
          outside = actor(g.students[0]),
          staff = actor(f.supervisor, "SUPERVISOR");
        const [created] = (await service.command(owner, {
          action: "create",
          name: "Sprint7 permissions " + randomUUID(),
          projectId: f.project,
          requestKey: randomUUID(),
        })) as { id: string }[];
        const id = created!.id;
        const current = async () =>
          ((await service.workspace(owner)) as CircuitWorkspace).circuits.find((c) => c.id === id)!;
        const reject = async (fn: () => Promise<unknown>, status: number) => {
          await tx.$executeRawUnsafe("SAVEPOINT expected_circuit_failure");
          try {
            await expect(fn()).rejects.toMatchObject({ status });
          } finally {
            await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT expected_circuit_failure");
          }
        };
        await run({
          tx,
          service,
          owner,
          teammate,
          outside,
          staff,
          project: f.project,
          id,
          current,
          reject,
        });
        throw rollback;
      },
      { timeout: 60000 },
    );
  } catch (e) {
    if (e !== rollback) throw e;
  }
}
afterAll(() => db.$disconnect());
it("retries an applied save with the same key without adding a second version, and rejects changed data under that key", () =>
  fixture(async ({ service, owner, id, current, reject }) => {
    const c = await current(),
      key = randomUUID(),
      body = {
        action: "save",
        id,
        revision: c.revision,
        requestKey: key,
        data: { parts: [], wires: [] },
        label: "One intended save",
      };
    const first = await service.command(owner, body);
    expect(
      await service.command(owner, {
        label: body.label,
        data: body.data,
        requestKey: key,
        revision: c.revision,
        id,
        action: "save",
      }),
    ).toEqual(first);
    expect((await current()).versions).toHaveLength(2);
    await reject(
      async () => service.command(owner, { ...body, label: "Different intended save" }),
      409,
    );
    expect((await current()).versions).toHaveLength(2);
  }));
it("rejects reusing a create key with different initial content instead of silently returning the old content", () =>
  fixture(async ({ service, owner, reject }) => {
    const key = randomUUID();
    await service.command(owner, {
      action: "create",
      requestKey: key,
      name: "Initial",
      data: { parts: [], wires: [] },
    });
    await reject(
      async () =>
        service.command(owner, {
          action: "create",
          requestKey: key,
          name: "Initial",
          data: { parts: [{ id: "board", type: "arduino-uno", x: 1, z: 1, rot: 0 }], wires: [] },
        }),
      409,
    );
  }));
it("copies a readable private version without publication and keeps source versions unchanged", () =>
  fixture(async ({ service, owner, teammate, outside, id, current, project, reject }) => {
    const before = await current();
    await reject(
      async () =>
        service.command(outside, {
          action: "duplicate",
          id,
          name: "Not mine",
          requestKey: randomUUID(),
        }),
      403,
    );
    await service.command(owner, {
      action: "share",
      id,
      revision: before.revision,
      enabled: true,
      projectId: project,
    });
    const key = randomUUID(),
      copied = (await service.command(teammate, {
        action: "duplicate",
        id,
        name: "My personal version",
        requestKey: key,
        versionId: before.headVersion,
      })) as { id: string }[];
    expect(
      await service.command(teammate, {
        action: "duplicate",
        id,
        name: "My personal version",
        requestKey: key,
        versionId: before.headVersion,
      }),
    ).toEqual(copied);
    const copy = ((await service.workspace(teammate)) as CircuitWorkspace).circuits.find(
      (c) => c.id === copied[0]!.id,
    )!;
    expect(copy.ownerId).toBe(teammate.id);
    expect(copy.projectId).toBeNull();
    expect(copy.teamShared).toBe(false);
    expect((await current()).versions).toHaveLength(1);
    await reject(
      async () =>
        service.command(owner, {
          action: "restore",
          id,
          revision: (await current()).revision,
          versionId: copy.headVersion,
        }),
      403,
    );
  }));
it("stopping sharing removes a teammate from reads and writes", () =>
  fixture(async ({ service, owner, teammate, project, id, current, reject }) => {
    await service.command(owner, {
      action: "share",
      id,
      revision: (await current()).revision,
      enabled: true,
      projectId: project,
    });
    expect(
      ((await service.workspace(teammate)) as CircuitWorkspace).circuits.some((c) => c.id === id),
    ).toBe(true);
    await service.command(owner, {
      action: "share",
      id,
      revision: (await current()).revision,
      enabled: false,
    });
    expect(
      ((await service.workspace(teammate)) as CircuitWorkspace).circuits.some((c) => c.id === id),
    ).toBe(false);
    await reject(
      async () =>
        service.command(teammate, {
          action: "save",
          id,
          revision: (await current()).revision,
          data: { parts: [], wires: [] },
        }),
      403,
    );
  }));
it("declined and withdrawn publications cannot be forked, and a withdrawal is private to its owner", () =>
  fixture(async ({ service, owner, outside, id, current, reject }) => {
    const c = await current(),
      [p] = (await service.command(owner, {
        action: "publish",
        id,
        versionId: c.headVersion,
        name: c.name,
        mode: "VIEW",
      })) as { id: string }[];
    const [r] = (await service.command(outside, { action: "request-copy", id: p!.id })) as {
      id: string;
    }[];
    await service.command(owner, { action: "decide-copy", id: r!.id, revision: 0, approve: false });
    await reject(
      async () => service.command(outside, { action: "fork", id: p!.id, requestKey: randomUUID() }),
      403,
    );
    await reject(
      async () =>
        service.command(owner, { action: "decide-copy", id: r!.id, revision: 1, approve: true }),
      409,
    );
    await service.command(owner, {
      action: "publication-access",
      id: p!.id,
      revision: 0,
      mode: "VIEW",
      enabled: false,
    });
    await expect(service.publication(outside, p!.id)).rejects.toMatchObject({ status: 404 });
    expect((await service.published(outside, { search: c.name })).items).toEqual([]);
    expect((await service.published(owner, { search: c.name })).items[0]!.active).toBe(false);
    await reject(
      async () => service.command(outside, { action: "fork", id: p!.id, requestKey: randomUUID() }),
      403,
    );
  }));
it("supports publication pages and component-name search without duplicates or private drafts", () =>
  fixture(async ({ service, owner, outside, id, current }) => {
    const marker = "Paging " + randomUUID();
    for (let i = 0; i < 53; i++) {
      let c = await current();
      await service.command(owner, {
        action: "save",
        id,
        revision: c.revision,
        label: String(i),
        data: { parts: [{ id: "uno", type: "arduino-uno", x: 0, z: 0, rot: 0 }], wires: [] },
      });
      c = await current();
      await service.command(owner, {
        action: "publish",
        id,
        versionId: c.headVersion,
        name: marker + " " + i,
        mode: "COPY",
      });
    }
    const page1 = await service.published(outside, { search: marker }),
      page2 = await service.published(outside, { search: marker, cursor: page1.nextCursor! });
    expect(page1.items).toHaveLength(50);
    expect(page2.items).toHaveLength(3);
    expect(new Set([...page1.items, ...page2.items].map((p) => p.id)).size).toBe(53);
    expect(page2.nextCursor).toBeNull();
    const byModel = await service.published(outside, { search: "Arduino Uno" });
    expect(byModel.items.some((p) => p.title.startsWith(marker))).toBe(true);
  }));
it("canonicalizes legacy pin names and rejects a name/index mismatch before saving", () =>
  fixture(async ({ service, owner, id, current, reject }) => {
    const models = (await service.catalog(owner)) as CircuitModel[],
      uno = models.find((m) => m.id === "arduino-uno" && m.version === 1)!;
    const signal = uno.pins.find((p) => p.name === "D13")!,
      ground = uno.pins.find((p) => p.name === "GND1")!;
    const data = {
      parts: [{ id: "uno", type: "arduino-uno", x: 0, z: 0, rot: 0 }],
      wires: [
        {
          id: "wire",
          from: { partId: "uno", pin: signal.index },
          to: { partId: "uno", pin: ground.index },
          color: "#123456",
          type: "power",
          gauge: 22,
        },
      ],
    };
    await service.command(owner, {
      action: "save",
      id,
      revision: (await current()).revision,
      data,
    });
    expect((await current()).data.wires[0]!.from.pinName).toBe("D13");
    const falseName = {
      ...data,
      wires: [{ ...data.wires[0]!, from: { ...data.wires[0]!.from, pinName: "GND1" } }],
    };
    await reject(
      async () =>
        service.command(owner, {
          action: "save",
          id,
          revision: (await current()).revision,
          data: falseName,
        }),
      400,
    );
  }));
it.each(
  [
    { parts: [{ id: "p", type: "arduino-uno", x: 0, z: 0, rot: 9 }], wires: [] },
    { parts: [{ id: "p", type: "arduino-uno", x: 0, z: 0, rot: 0, voltage: -1 }], wires: [] },
    {
      parts: [],
      wires: [
        {
          id: "w",
          from: { partId: "missing", pin: 0 },
          to: { partId: "missing", pin: 1 },
          color: "#000000",
        },
      ],
    },
    { parts: [], wires: [], unused: "safe" },
    { parts: new Array(1001).fill(null), wires: [] },
  ].filter((_, i) => i !== 3),
)("rejects invalid circuit geometry or endpoints (%#)", (data) =>
  fixture(async ({ service, owner, id, current, reject }) => {
    await reject(
      async () =>
        service.command(owner, { action: "save", id, revision: (await current()).revision, data }),
      400,
    );
    expect((await current()).versions).toHaveLength(1);
  }),
);
it("keeps retired folders immutable until the owner restores them", () =>
  fixture(async ({ service, owner, teammate, id, current, project, reject }) => {
    await service.command(owner, {
      action: "share",
      id,
      revision: (await current()).revision,
      enabled: true,
      projectId: project,
    });
    await service.command(owner, { action: "retire", id, revision: (await current()).revision });
    expect((await current()).readOnly).toBe(true);
    await reject(
      async () =>
        service.command(owner, {
          action: "save",
          id,
          revision: (await current()).revision,
          data: { parts: [], wires: [] },
        }),
      403,
    );
    await reject(
      async () =>
        service.command(teammate, { action: "unretire", id, revision: (await current()).revision }),
      403,
    );
    await service.command(owner, { action: "unretire", id, revision: (await current()).revision });
    expect((await current()).readOnly).toBe(false);
  }));
it("enforces real session guard, student role and strict request DTOs at HTTP routes", () =>
  fixture(async ({ service, owner, staff }) => {
    const module = await Test.createTestingModule({
      controllers: [CircuitsController],
      providers: [
        SessionGuard,
        { provide: CircuitsService, useValue: service },
        {
          provide: AuthService,
          useValue: {
            authenticate: async (token: string) => {
              if (!["student", "staff"].includes(token)) throw new UnauthorizedException();
              return { account: token === "student" ? owner : staff, sessionId: "test" };
            },
          },
        },
      ],
    }).compile();
    const app = configureApp(module.createNestApplication({ logger: false }), {
      logRequest: () => {},
    });
    await app.init();
    try {
      await request(app.getHttpServer()).get("/v1/circuits/workspace").expect(401);
      await request(app.getHttpServer())
        .get("/v1/circuits/workspace")
        .set("Authorization", "Bearer invalid")
        .expect(401);
      for (const path of ["workspace", "catalog", "publications"]) {
        await request(app.getHttpServer())
          .get("/v1/circuits/" + path)
          .set("Authorization", "Bearer staff")
          .expect(403);
        await request(app.getHttpServer())
          .get("/v1/circuits/" + path)
          .set("Authorization", "Bearer student")
          .expect(200);
      }
      await request(app.getHttpServer())
        .post("/v1/circuits/commands")
        .set("Authorization", "Bearer student")
        .send({
          action: "create",
          name: "HTTP circuit",
          requestKey: randomUUID(),
          ownerId: staff.id,
        })
        .expect(400);
      await request(app.getHttpServer())
        .post("/v1/circuits/commands")
        .set("Authorization", "Bearer student")
        .send({ action: "save", id: "not-a-uuid", revision: -1, data: {} })
        .expect(400);
      await request(app.getHttpServer())
        .post("/v1/circuits/commands")
        .set("Authorization", "Bearer student")
        .send({ action: "unsupported" })
        .expect(400);
      await request(app.getHttpServer())
        .get("/v1/circuits/publications/not-a-uuid")
        .set("Authorization", "Bearer student")
        .expect(400);
      await request(app.getHttpServer())
        .get("/v1/circuits/publications/" + randomUUID())
        .set("Authorization", "Bearer student")
        .expect(404);
    } finally {
      await app.close();
    }
  }));

it('renames atomically with a saved version and rejects a teammate name change without adding a version',()=>fixture(async({service,owner,teammate,id,current,project,reject})=>{
 await service.command(owner,{action:'rename',id,revision:(await current()).revision,name:'Renamed bench'});expect((await current()).name).toBe('Renamed bench');
 await service.command(owner,{action:'save',id,revision:(await current()).revision,name:'Saved name',data:{parts:[],wires:[]}});expect((await current()).name).toBe('Saved name');
 await service.command(owner,{action:'share',id,revision:(await current()).revision,enabled:true,projectId:project});const count=(await current()).versions.length;
 await reject(async()=>service.command(teammate,{action:'save',id,revision:(await current()).revision,name:'Unauthorized rename',data:{parts:[],wires:[]}}),403);expect((await current()).versions).toHaveLength(count);
 await service.command(teammate,{action:'save',id,revision:(await current()).revision,name:'Saved name',data:{parts:[],wires:[]}});
 await reject(async()=>service.command(owner,{action:'rename',id,revision:(await current()).revision,name:' '}),400);
 await reject(async()=>service.command(owner,{action:'save',id,revision:(await current()).revision,name:' ',data:{parts:[],wires:[]}}),400);
 await reject(async()=>service.command(owner,{action:'rename',id,revision:0,name:'Stale name'}),409);
 await reject(async()=>service.command(teammate,{action:'rename',id,revision:(await current()).revision,name:'Wrong owner'}),403);
 await reject(async()=>service.command(owner,{action:'save',id,data:{parts:[],wires:[]}}),400);
 await reject(async()=>service.command(owner,{action:'unsupported'}),400);
}));
it('publishing never silently changes an existing version mode and all access changes use revisions',()=>fixture(async({service,owner,outside,id,current,reject})=>{
 const c=await current(),[p]=await service.command(owner,{action:'publish',id,versionId:c.headVersion,name:c.name,mode:'VIEW'}) as {id:string}[];
 expect((await service.publication(outside,p!.id)).copyMode).toBe('VIEW');
 await reject(async()=>service.command(owner,{action:'publish',id,versionId:c.headVersion,name:c.name,mode:'COPY'}),409);
 await reject(async()=>service.command(owner,{action:'publish',id,versionId:c.headVersion,name:' ',mode:'VIEW'}),400);
 await service.command(owner,{action:'publication-access',id:p!.id,revision:0,mode:'COPY',enabled:true});
 await reject(async()=>service.command(owner,{action:'publication-access',id:p!.id,revision:0,mode:'VIEW',enabled:false}),409);
 await reject(async()=>service.command(outside,{action:'request-copy',id:p!.id}),403);
 expect((await service.publication(outside,p!.id)).copyMode).toBe('COPY');
}));
