import { PurchaseAIProvider } from "../../src/project-finance/purchase-ai.provider";
import { overlap, freshQuery } from "../helpers/concurrent";
import "reflect-metadata";
import { Test } from "@nestjs/testing";
import request from "supertest";
import * as argon2 from "argon2";
import { AppModule } from "../../src/app.module";
import { configureApp } from "../../src/configure-app";
import { Database } from "../../src/database/database.service";
import { Mailer } from "../../src/mail/services/mailer.service";
import { randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, ForbiddenException } from "@nestjs/common";
import { Role } from "../../src/common/security/identity";
import { ProjectFinanceService } from "../../src/project-finance/project-finance.service";
describe("Sprint 2B project finance", () => {
  let app: any, db: Database, pid: string, otherPid: string, bom: any, expense: any;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const call = (
    method: "get" | "post" | "put" | "patch",
    suffix: string,
    who = "a",
    body?: any,
  ) => {
    const r = (request(app.getHttpServer()) as any)[method]("/v1/projects/" + pid + suffix);
    if (who) r.set("Authorization", "Bearer " + tokens[who]);
    return body === undefined ? r : r.send(body);
  };
  beforeAll(async () => {
    if (!process.env.DATABASE_URL?.includes("_test"))
      throw Error("Disposable test database required");
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PurchaseAIProvider)
      .useValue({
        extract: async () => ({
          name: "Resistor",
          quantity: 2,
          amount: "4",
          basis: "unit",
          currency: "ILS",
          seller: null,
          date: null,
          itemCount: 1,
        }),
        transcribe: async () => "اشتريت مقاومتين سعر الواحدة 4 شيكل",
      })
      .overrideProvider(Mailer)
      .useValue({ send: async () => {} })
      .compile();
    app = configureApp(mod.createNestApplication());
    await app.init();
    db = app.get(Database);
    await db.$executeRawUnsafe("TRUNCATE labassist_student.accounts CASCADE");
    // Migrations define catalog tables but deliberately do not seed product data.
    await db.$executeRaw`INSERT INTO labassist_student.catalog_categories(id,name_en,name_ar,sort_order) VALUES('finance_test_category','Finance test components','Finance test components',987654) ON CONFLICT(id) DO NOTHING`;
    await db.$executeRaw`INSERT INTO labassist_student.catalog_models(id,version,name,definition) VALUES('finance_test_model',1,'Finance test model','{}'::jsonb) ON CONFLICT(id,version) DO NOTHING`;
    await db.$executeRaw`INSERT INTO labassist_student.catalog_parts(key,model_id,model_version,category_id,name_en,name_ar,active) VALUES('finance_test_sensor','finance_test_model',1,'finance_test_category','Finance test temperature sensor','Finance test temperature sensor',true) ON CONFLICT(key) DO NOTHING`;

    const hash = await argon2.hash("FinanceTest123!");
    const head = (
      await db.$queryRaw<
        any[]
      >`INSERT INTO labassist_student.accounts(role,full_name,email,status,password_hash,activated_at) VALUES('DEPARTMENT_HEAD','Head','head@najah.edu','ACTIVE',${hash},now()) RETURNING id`
    )[0].id;
    const sup = (
      await db.$queryRaw<
        any[]
      >`INSERT INTO labassist_student.accounts(role,full_name,email,employee_number,created_by,status,password_hash,activated_at) VALUES('SUPERVISOR','Supervisor','finance.sup@najah.edu','3010',${head}::uuid,'ACTIVE',${hash},now()) RETURNING id`
    )[0].id;
    for (const [name, num] of Object.entries({
      a: "20264001",
      b: "20264002",
      c: "20264003",
      d: "20264004",
    })) {
      ids[name] = (
        await db.$queryRaw<
          any[]
        >`INSERT INTO labassist_student.accounts(role,full_name,email,university_number,created_by,status,password_hash,activated_at) VALUES('STUDENT',${name},${"s" + num + "@stu.najah.edu"},${num},${head}::uuid,'ACTIVE',${hash},now()) RETURNING id`
      )[0].id;
      tokens[name] = (
        await request(app.getHttpServer())
          .post("/v1/auth/login")
          .send({
            role: "STUDENT",
            identifier: "s" + num + "@stu.najah.edu",
            password: "FinanceTest123!",
          })
          .expect(201)
      ).body.accessToken;
    }
    tokens.sup = (
      await request(app.getHttpServer())
        .post("/v1/auth/login")
        .send({ role: "SUPERVISOR", identifier: "3010", password: "FinanceTest123!" })
        .expect(201)
    ).body.accessToken;
    await db.$transaction(async (tx) => {
      const term = (
        await tx.$queryRaw<
          any[]
        >`INSERT INTO labassist_student.academic_terms(name,starts_on) VALUES('Finance test',current_date) RETURNING id`
      )[0].id;
      await tx.$executeRaw`INSERT INTO labassist_student.term_workshop_capacity(term_id) VALUES(${term}::uuid)`;
      for (const student of Object.values(ids))
        await tx.$executeRaw`INSERT INTO labassist_student.student_enrollments(student_id,term_id) VALUES(${student}::uuid,${term}::uuid)`;
      for (const pair of [
        ["a", "b"],
        ["c", "d"],
      ]) {
        const p = (
          await tx.$queryRaw<
            any[]
          >`INSERT INTO labassist_student.projects(term_id,name,formed_by) VALUES(${term}::uuid,'Finance project',${head}::uuid) RETURNING id`
        )[0].id;
        await tx.$executeRaw`INSERT INTO labassist_student.project_supervisors(project_id,supervisor_id) VALUES(${p}::uuid,${sup}::uuid)`;
        for (const name of pair)
          await tx.$executeRaw`INSERT INTO labassist_student.project_students(project_id,term_id,student_id) VALUES(${p}::uuid,${term}::uuid,${ids[name]}::uuid)`;
        if (pair[0] === "a") pid = p;
        else otherPid = p;
      }
    });
  });
  afterAll(async () => {
    await app?.close();
  });
  it("protects finance from unauthenticated, other-team and supervisor access and starts without invented budget", async () => {
    await call("get", "/finance", "").expect(401);
    await call("get", "/finance", "c").expect(404);
    await call("get", "/finance", "sup").expect(403);
    expect((await call("get", "/finance").expect(200)).body).toMatchObject({
      budget: null,
      bom: [],
      expenses: [],
    });
    await call("post", "/bom/suggestions", "a", {
      items: [{ name: "Pending", quantity: 1, role: "", reason: "" }],
    }).expect(400);
    await call("post", "/bom", "a", {
      name: "Sensor",
      quantityRequired: 1,
      estimatedUnitPrice: "10.00",
      notes: "",
    }).expect(400);
  });
  it("serializes initial budgets and rejects stale revisions and currency changes", async () => {
    const results = await Promise.all(
      ["a", "b"].map((who) =>
        call("put", "/budget", who, { amount: "100.00", currency: "ILS", expectedRevision: null }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const edits = await Promise.all(
      ["a", "b"].map((who) =>
        call("put", "/budget", who, { amount: "120.00", currency: "ILS", expectedRevision: 0 }),
      ),
    );
    expect(edits.map((r) => r.status).sort()).toEqual([200, 409]);
    await call("put", "/budget", "a", {
      amount: "120.00",
      currency: "USD",
      expectedRevision: 1,
    }).expect(400);
    await call("put", "/budget", "a", {
      amount: "-1",
      currency: "ILS",
      expectedRevision: 1,
    }).expect(400);
  });
  it("shares BOM, allows an unknown estimate and guards concurrent edits", async () => {
    bom = (
      await call("post", "/bom", "a", {
        name: "Light sensor",
        quantityRequired: 3,
        estimatedUnitPrice: "10.00",
        notes: "LDR module",
      }).expect(201)
    ).body;
    const edits = await Promise.all(
      ["a", "b"].map((who) =>
        call("patch", "/bom/" + bom.id, who, {
          expectedRevision: 0,
          name: "Light sensor",
          quantityRequired: 3,
          estimatedUnitPrice: "10.00",
          notes: "Shared note",
          isNeeded: true,
          notNeededReason: "",
        }),
      ),
    );
    expect(edits.map((r) => r.status).sort()).toEqual([200, 409]);
    const unknown = (
      await call("post", "/bom", "b", {
        name: "Enclosure",
        quantityRequired: 1,
        estimatedUnitPrice: null,
        notes: "",
      }).expect(201)
    ).body;
    expect(unknown.estimatedUnitPrice).toBeNull();
    const f = (await call("get", "/finance", "b").expect(200)).body;
    expect(f.bom).toHaveLength(2);
    expect(f.budget).toMatchObject({ amount: "120.00", estimatedKnown: "30.00", unpricedItems: 1 });
  });
  it("posts a simultaneous duplicate purchase once and derives the totals and acquired quantity", async () => {
    const body = {
      requestKey: randomUUID(),
      purchasedOn: "2026-11-01",
      sellerName: "Parts shop",
      lines: [{ bomItemId: bom.id, label: "Light sensor", quantity: 2, unitPrice: "9.50" }],
    };
    const results = await overlap<any>(
      "SELECT pg_advisory_xact_lock(hashtext($1))",
      ["finance:" + pid],
      () => [1, 2].map(() => call("post", "/expenses", "a", body).then((r: any) => r)),
    );
    expect(results.map((r) => r.status)).toEqual([201, 201]);
    expect(results[0].body.id).toBe(results[1].body.id);
    expense = results[0].body;
    expect(
      await freshQuery(
        "SELECT count(*)::int AS n FROM labassist_student.project_expenses WHERE project_id=$1 AND request_key=$2",
        [pid, body.requestKey],
      ),
    ).toEqual([{ n: 1 }]);
    expect(
      await freshQuery(
        "SELECT count(*)::int AS n FROM labassist_student.project_expense_lines WHERE expense_id=$1",
        [expense.id],
      ),
    ).toEqual([{ n: 1 }]);
    const f = (await call("get", "/finance", "b")).body;
    expect(f.expenses).toHaveLength(1);
    expect(f.budget).toMatchObject({ spent: "19.00", remaining: "101.00" });
    expect(f.bom.find((x: any) => x.id === bom.id)).toMatchObject({
      acquiredQuantity: 2,
      missingQuantity: 1,
      supplyStatus: "PARTIAL",
    });
    await call("post", "/expenses", "a", { ...body, sellerName: "Changed seller" }).expect(409);
  });
  it("shares owned quantities without creating expenses", async () => {
    const before = (await call("get", "/finance", "a").expect(200)).body;
    const item = before.bom.find((p: any) => p.id === bom.id);
    await call("patch", "/bom/" + bom.id, "a", { expectedRevision: item.revision, name: item.name, quantityRequired: item.quantityRequired, ownedQuantity: 1, estimatedUnitPrice: item.estimatedUnitPrice, notes: item.notes, isNeeded: true, notNeededReason: "" }).expect(200);
    const teammate = (await call("get", "/finance", "b").expect(200)).body;
    expect(teammate.bom.find((p: any) => p.id === bom.id)).toMatchObject({ ownedQuantity: 1, acquiredQuantity: 2, missingQuantity: 0 });
    expect(teammate.budget).toMatchObject({ spent: "19.00", remainingEstimatedPurchasing: "0.00" });
    expect(teammate.expenses).toHaveLength(before.expenses.length);
    const updated = teammate.bom.find((p: any) => p.id === bom.id);
    await call("patch", "/bom/" + bom.id, "a", { expectedRevision: updated.revision, name: updated.name, quantityRequired: updated.quantityRequired, ownedQuantity: 0, estimatedUnitPrice: updated.estimatedUnitPrice, notes: updated.notes, isNeeded: true, notNeededReason: "" }).expect(200);
  });
  it("rolls back a purchase with an item from a different team and rejects receipt/actor spoofing", async () => {
    await request(app.getHttpServer()).put(`/v1/projects/${otherPid}/budget`).set("Authorization", `Bearer ${tokens.c}`).send({amount:"100.00",currency:"USD",expectedRevision:null}).expect(200);
    await request(app.getHttpServer()).post(`/v1/projects/${otherPid}/expenses`).set("Authorization", `Bearer ${tokens.c}`).send({requestKey:randomUUID(),purchasedOn:"2026-11-01",sellerName:"USD shop",lines:[{label:"Fractional price",quantity:3,unitPrice:"0.10"}]}).expect(201);
    expect((await request(app.getHttpServer()).get(`/v1/projects/${otherPid}/finance`).set("Authorization", `Bearer ${tokens.c}`).expect(200)).body.budget).toMatchObject({currency:"USD",spent:"0.30",remaining:"99.70"});
    const foreign = (
      await db.$queryRaw<
        any[]
      >`INSERT INTO labassist_student.project_bom_items(project_id,name,quantity_required,created_by,updated_by) VALUES(${otherPid}::uuid,'Foreign part',1,${ids.c}::uuid,${ids.c}::uuid) RETURNING id`
    )[0].id;
    const body = {
      requestKey: randomUUID(),
      purchasedOn: "2026-11-01",
      sellerName: "Shop",
      lines: [{ bomItemId: foreign, label: "Invalid", quantity: 1, unitPrice: "1.00" }],
    };
    await call("post", "/expenses", "a", body).expect(400);
    await call("post", "/expenses", "a", { ...body, createdBy: ids.c }).expect(400);
    await call("post", "/expenses", "a", {
      ...body,
      receiptFileId: randomUUID(),
      lines: [{ label: "Receipt test", quantity: 1, unitPrice: "1.00" }],
    }).expect(400);
    expect((await call("get", "/finance")).body.expenses).toHaveLength(1);
  });
  it("marks a part not needed without deleting purchase history and voids a purchase once", async () => {
    const current = (await call("get", "/finance", "b").expect(200)).body.bom.find((item: any) => item.id === bom.id);
    expect(current.revision).toBe(3);
    await call("patch", "/bom/" + bom.id, "b", {
      expectedRevision: current.revision,
      name: "Light sensor",
      quantityRequired: 3,
      estimatedUnitPrice: "10.00",
      notes: "",
      isNeeded: false,
      notNeededReason: "Not required in the final design",
    }).expect(200);
    expect((await call("get", "/finance")).body.budget.spent).toBe("19.00");
    const results = await Promise.all(
      ["a", "b"].map((who) =>
        call("post", "/expenses/" + expense.id + "/void", who, {
          expectedRevision: expense.revision,
          reason: "Returned to supplier",
        }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const f = (await call("get", "/finance")).body;
    expect(f.budget).toMatchObject({ spent: "0.00", remaining: "120.00", estimatedKnown: "0.00" });
    expect(f.expenses[0]).toMatchObject({ status: "VOIDED", amount: "19.00" });
    expect(f.bom.find((x: any) => x.id === bom.id)).toMatchObject({
      isNeeded: false,
      acquiredQuantity: 0,
      supplyStatus: "NOT_NEEDED",
    });
  });
  it("rejects invalid prices and future purchases and supports a zero budget without hiding overspend", async () => {
    await call("post", "/expenses", "a", {
      requestKey: randomUUID(),
      purchasedOn: "2099-01-01",
      sellerName: "",
      lines: [{ label: "Future", quantity: 1, unitPrice: "1.00" }],
    }).expect(400);
    await call("post", "/expenses", "a", {
      requestKey: randomUUID(),
      purchasedOn: "2026-11-01",
      sellerName: "",
      lines: [{ label: "Invalid price", quantity: 1, unitPrice: "1.001" }],
    }).expect(400);
    await call("put", "/budget", "a", {
      amount: "0.00",
      currency: "ILS",
      expectedRevision: 1,
    }).expect(200);
    await call("post", "/expenses", "a", {
      requestKey: randomUUID(),
      purchasedOn: "2026-11-01",
      sellerName: "",
      lines: [{ label: "Over budget", quantity: 1, unitPrice: "1.00" }],
    }).expect(201);
    expect((await call("get", "/finance")).body.budget).toMatchObject({
      amount: "0.00",
      spent: "1.00",
      remaining: "-1.00",
    });
  });
  it("overlaps conflicting purchase payloads and observes exactly one persisted spend and audit transition", async () => {
    const requestKey = randomUUID();
    const body = {
      requestKey,
      purchasedOn: "2026-11-01",
      sellerName: "A",
      lines: [{ label: "Race purchase", quantity: 1, unitPrice: "3.00" }],
    };
    const results = await overlap<any>(
      "SELECT pg_advisory_xact_lock(hashtext($1))",
      ["finance:" + pid],
      () =>
        ["A", "B"].map((sellerName) =>
          call("post", "/expenses", "a", { ...body, sellerName }).then((r: any) => r),
        ),
    );
    expect(results.map((r: any) => r.status).sort()).toEqual([201, 409]);
    const id = results.find((r: any) => r.status === 201)!.body.id;
    const rows = await freshQuery(
      "SELECT e.seller_name,e.status,t.amount::text,(SELECT count(*)::int FROM labassist_student.project_expense_lines l WHERE l.expense_id=e.id) AS lines,(SELECT count(*)::int FROM labassist_student.audit_events a WHERE a.payload->'after'->>'id'=e.id::text AND a.event_key='project_expenses_INSERT') AS inserted,(SELECT count(*)::int FROM labassist_student.audit_events a WHERE a.payload->'after'->>'id'=e.id::text AND a.event_key='project_expenses_UPDATE') AS posted FROM labassist_student.project_expenses e JOIN labassist_student.project_expense_totals t ON t.id=e.id WHERE e.project_id=$1 AND request_key=$2",
      [pid, requestKey],
    );
    expect(rows).toEqual([
      {
        seller_name: results[0].status === 201 ? "A" : "B",
        status: "POSTED",
        amount: "3.00",
        lines: 1,
        inserted: 1,
        posted: 1,
      },
    ]);
    const voids = await overlap<any>(
      "SELECT pg_advisory_xact_lock(hashtext($1))",
      ["finance:" + pid],
      () =>
        ["a", "b"].map((who) =>
          call("post", "/expenses/" + id + "/void", who, {
            expectedRevision: 1,
            reason: "Race return",
          }).then((r: any) => r),
        ),
    );
    expect(voids.map((r: any) => r.status).sort()).toEqual([200, 409]);
    expect(
      await freshQuery(
        "SELECT status,revision FROM labassist_student.project_expenses WHERE id=$1",
        [id],
      ),
    ).toEqual([{ status: "VOIDED", revision: 2 }]);
    expect(
      (
        await freshQuery(
          "SELECT count(*)::int AS n FROM labassist_student.audit_events WHERE payload->'after'->>'id'=$1 AND payload->'after'->>'status'='VOIDED'",
          [id],
        )
      )[0].n,
    ).toBe(1);
    expect(
      (
        await freshQuery(
          "SELECT spent::text FROM labassist_student.project_finance_summary WHERE project_id=$1",
          [pid],
        )
      )[0].spent,
    ).toBe("1.00");
  });
  it("rejects removed receipt routes and new attachment fields while preserving legacy file references", async () => {
    await call("post", "/receipts", "a", { name: "receipt.pdf", content: "JVBERg==" }).expect(404);
    await call("get", "/receipts/" + randomUUID(), "a").expect(404);
    const [file] = await db.$queryRaw<
      { id: string }[]
    >`INSERT INTO labassist_student.files(uploaded_by,storage_key,original_name,mime_type,byte_size,status) VALUES(${ids.a}::uuid,${"legacy/" + randomUUID()},'legacy.pdf','application/pdf',1,'READY') RETURNING id`;
    const body = {
      requestKey: randomUUID(),
      purchasedOn: "2026-11-01",
      sellerName: "Legacy",
      receiptFileId: file.id,
      lines: [{ label: "Legacy expense", quantity: 1, unitPrice: "2.00" }],
    };
    await call("post", "/expenses", "a", body).expect(400);
    const [old] = await db.$queryRaw<
      { id: string }[]
    >`SELECT labassist_student.record_project_expense(${ids.a}::uuid,${pid}::uuid,${body.requestKey}::uuid,'2026-11-01'::date,'Legacy',${JSON.stringify(body.lines.map((l) => ({ label: l.label, quantity: l.quantity, unit_price: Number(l.unitPrice) })))}::jsonb,${file.id}::uuid) AS id`;
    expect(
      (await call("get", "/finance")).body.expenses.find((e: any) => e.id === old.id).receiptFileId,
    ).toBe(file.id);
    await call("post", "/expenses/" + old.id + "/void", "a", {
      expectedRevision: 1,
      reason: "Preserve old history",
    }).expect(200);
    expect(
      await freshQuery(
        "SELECT receipt_file_id FROM labassist_student.project_expenses WHERE id=$1",
        [old.id],
      ),
    ).toEqual([{ receipt_file_id: file.id }]);
    expect(
      await freshQuery("SELECT id FROM labassist_student.files WHERE id=$1", [file.id]),
    ).toEqual([{ id: file.id }]);
  });
  it("previews and transcribes without saving or exposing another team", async () => {
    const before = await freshQuery(
      "SELECT count(*)::int AS n FROM labassist_student.project_expenses WHERE project_id=$1",
      [pid],
    );
    await call("post", "/purchase-assistant/preview", "c", { text: "purchase" }).expect(404);
    await call("post", "/purchase-assistant/preview", "sup", { text: "purchase" }).expect(403);
    const preview = await call("post", "/purchase-assistant/preview", "a", {
      text: "اشتريت مقاومتين سعر الواحدة 4 شيكل",
    }).expect(201);
    expect(preview.body).toMatchObject({
      label: "Resistor",
      quantity: 2,
      unitPrice: "4",
      canApply: true,
    });
    const audio = await call("post", "/purchase-assistant/transcribe", "a", {
      content: Buffer.from("test audio bytes").toString("base64"),
      format: "webm",
    }).expect(201);
    expect(audio.body.transcript).toContain("مقاومتين");
    expect(
      await freshQuery(
        "SELECT count(*)::int AS n FROM labassist_student.project_expenses WHERE project_id=$1",
        [pid],
      ),
    ).toEqual(before);
  });
  it("shares AI BOM requirements with finance without colliding with manual edits", async () => {
    const input = {
      items: [{ name: "AI enclosure", quantity: 2, role: "Protection", reason: "Outdoor use" }],
    };
    await call("post", "/bom/suggestions", "c", input).expect(404);
    await call("post", "/bom/suggestions", "a", input).expect(201);
    const f = (await call("get", "/finance", "b").expect(200)).body;
    const item = f.bom.find((part: any) => part.name === "AI enclosure");
    expect(item).toMatchObject({ quantityRequired: 2, estimatedUnitPrice: null });
    await call("patch", "/bom/" + item.id, "a", {
      expectedRevision: item.revision,
      name: item.name,
      quantityRequired: 3,
      estimatedUnitPrice: null,
      notes: item.notes,
      isNeeded: true,
      notNeededReason: "",
    }).expect(200);
    await call("patch", "/bom/" + item.id + "/suggestion", "b", {
      expectedRevision: item.revision + 1,
      quantity: 4,
    }).expect(200);
    const refreshed = (await call("get", "/finance", "a").expect(200)).body.bom.find(
      (part: any) => part.id === item.id,
    );
    expect(refreshed.quantityRequired).toBe(4);
  });
  it("resolves exact saved BOM catalog names without confusing different variants", async () => {
    const catalog = await db.$queryRaw<{ key: string; name_en: string }[]>`SELECT key,name_en FROM labassist_student.catalog_parts WHERE key='finance_test_sensor' AND active`;
    expect(catalog).toHaveLength(1);
    for (const name of [catalog[0].name_en, catalog[0].name_en + " custom variant"]) {
      await call("post", "/bom", "a", { name, quantityRequired: 1, estimatedUnitPrice: null, notes: "" }).expect(201);
    }
    const { body } = await call("get", "/bom").expect(200);
    expect(body.find((b: any) => b.name === catalog[0].name_en)).toMatchObject({ catalogKey: catalog[0].key });
    expect(body.find((b: any) => b.name === catalog[0].name_en + " custom variant")).toMatchObject({ catalogKey: null });
  });
  it("persists catalog-linked specifications, precise estimates and actual purchases without double counting", async () => {
    const before = (await call("get", "/finance").expect(200)).body;
    const payload = { catalogKey: "finance_test_sensor", name: "Finance test temperature sensor", quantityRequired: 5, ownedQuantity: 2, estimatedUnitPrice: "2.35", notes: "3.3 V, digital output" };
    const created = (await call("post", "/bom", "a", payload).expect(201)).body;
    const first = (await call("get", "/finance", "b").expect(200)).body;
    expect(first.bom.find((x: any) => x.id === created.id)).toMatchObject({ catalogKey: payload.catalogKey, notes: payload.notes, quantityRequired: 5, ownedQuantity: 2, acquiredQuantity: 0, missingQuantity: 3, estimatedUnitPrice: "2.35" });
    expect(first.budget.estimatedKnown).toBe((Number(before.budget.estimatedKnown) + 11.75).toFixed(2));
    expect(first.budget.remainingEstimatedPurchasing).toBe((Number(before.budget.remainingEstimatedPurchasing) + 7.05).toFixed(2));
    await call("patch", `/bom/${created.id}`, "a", { ...payload, expectedRevision: created.revision, quantityRequired: 6, ownedQuantity: 3, estimatedUnitPrice: "2.99", notes: "3.3 V, calibrated", isNeeded: true, notNeededReason: "" }).expect(200);
    const updated = (await call("get", "/finance", "a").expect(200)).body.bom.find((x: any) => x.id === created.id);
    expect(updated).toMatchObject({ quantityRequired: 6, ownedQuantity: 3, missingQuantity: 3, notes: "3.3 V, calibrated", estimatedUnitPrice: "2.99" });
    const expense = { requestKey: randomUUID(), purchasedOn: "2026-11-01", sellerName: "Local parts shop", lines: [{ bomItemId: created.id, label: payload.name, quantity: 2, unitPrice: "1.01" }] };
    await call("post", "/expenses", "a", expense).expect(201);
    const after = (await call("get", "/finance", "b").expect(200)).body;
    expect(after.bom.find((x: any) => x.id === created.id)).toMatchObject({ ownedQuantity: 3, acquiredQuantity: 2, missingQuantity: 1 });
    expect(after.budget.spent).toBe((Number(before.budget.spent) + 2.02).toFixed(2));
    expect(after.budget.remaining).toBe((Number(before.budget.remaining) - 2.02).toFixed(2));
    expect(after.budget.estimatedKnown).toBe((Number(before.budget.estimatedKnown) + 17.94).toFixed(2));
    expect(after.budget.remainingEstimatedPurchasing).toBe((Number(before.budget.remainingEstimatedPurchasing) + 2.99).toFixed(2));
    await call("post", "/bom", "a", { ...payload, ownedQuantity: -1 }).expect(400);
    await call("post", "/bom", "a", { ...payload, quantityRequired: 1000001 }).expect(400);
    await call("post", "/bom", "a", { ...payload, estimatedUnitPrice: "1.001" }).expect(400);
    await call("patch", `/bom/${created.id}`, "c", { ...payload, expectedRevision: 1, isNeeded: true, notNeededReason: "" }).expect(404);
    await call("patch", `/bom/${created.id}`, "sup", { ...payload, expectedRevision: 1, isNeeded: true, notNeededReason: "" }).expect(403);
    const foreign = (await db.$queryRaw<{id:string}[]>`SELECT id FROM labassist_student.project_bom_items WHERE project_id=${otherPid}::uuid LIMIT 1`)[0].id;
    await call("patch", `/bom/${foreign}`, "a", { ...payload, expectedRevision: 0, isNeeded: true, notNeededReason: "" }).expect(404);
    await call("post", `/expenses/${randomUUID()}/void`, "a", { expectedRevision: 0, reason: "invalid identifier" }).expect(404);
  });
  it("serializes distinct simultaneous purchases and preserves both exact cent totals", async () => {
    const before = (await call("get", "/finance", "a").expect(200)).body;
    const keys = [randomUUID(), randomUUID()];
    const results = await overlap<any>("SELECT pg_advisory_xact_lock(hashtext($1))", ["finance:" + pid], () => keys.map((requestKey, index) => call("post", "/expenses", index ? "b" : "a", { requestKey, purchasedOn: "2026-11-01", sellerName: "Concurrent shop", lines: [{ label: "One cent component", quantity: 1, unitPrice: "0.01" }] }).then((r: any) => r)));
    expect(results.map((r: any) => r.status)).toEqual([201, 201]);
    expect(new Set(results.map((r: any) => r.body.id)).size).toBe(2);
    const after = (await call("get", "/finance", "b").expect(200)).body;
    expect(after.expenses).toHaveLength(before.expenses.length + 2);
    expect(after.budget.spent).toBe((Number(before.budget.spent) + 0.02).toFixed(2));
    expect(after.budget.remaining).toBe((Number(before.budget.remaining) - 0.02).toFixed(2));
    expect(await freshQuery("SELECT count(*)::int AS n FROM labassist_student.project_expenses WHERE project_id=$1 AND request_key=ANY($2::uuid[])", [pid, keys])).toEqual([{ n: 2 }]);
  });
  it("refuses unknown or retired catalog links and renaming a catalog-linked item", async () => {
    await db.$executeRaw`INSERT INTO labassist_student.catalog_parts(key,model_id,model_version,category_id,name_en,name_ar,active) VALUES('finance_test_retired','finance_test_model',1,'finance_test_category','Retired finance part','Retired finance part',false) ON CONFLICT(key) DO NOTHING`;
    const before = (await call("get", "/finance").expect(200)).body;
    const base = { name: "Linked sensor", quantityRequired: 1, estimatedUnitPrice: null, notes: "" };
    await call("post", "/bom", "a", { ...base, catalogKey: "finance_missing_part" }).expect(400);
    await call("post", "/bom", "a", { ...base, catalogKey: "finance_test_retired" }).expect(400);
    expect((await call("get", "/finance").expect(200)).body.bom).toHaveLength(before.bom.length);
    const linked = (
      await call("post", "/bom", "a", { ...base, catalogKey: "finance_test_sensor" }).expect(201)
    ).body;
    const patch = { ...base, expectedRevision: linked.revision, isNeeded: true, notNeededReason: "" };
    await call("patch", "/bom/" + linked.id, "b", { ...patch, name: "Renamed sensor" }).expect(400);
    await call("patch", "/bom/" + linked.id, "b", { ...patch, name: "  Linked sensor  ", quantityRequired: 2 }).expect(200);
    expect(
      (await call("get", "/finance", "a").expect(200)).body.bom.find((x: any) => x.id === linked.id),
    ).toMatchObject({ name: "Linked sensor", catalogKey: "finance_test_sensor", quantityRequired: 2, revision: linked.revision + 1 });
  });
  it("replaces only the remaining quantity with a catalog component and keeps purchase history", async () => {
    const original = (
      await call("post", "/bom", "a", { name: "Analog sensor", quantityRequired: 4, ownedQuantity: 1, estimatedUnitPrice: "5.00", notes: "" }).expect(201)
    ).body;
    await call("post", "/expenses", "a", { requestKey: randomUUID(), purchasedOn: "2026-11-01", sellerName: "Parts shop", lines: [{ bomItemId: original.id, label: "Analog sensor", quantity: 1, unitPrice: "5.00" }] }).expect(201);
    const before = (await call("get", "/finance", "b").expect(200)).body;
    const item = before.bom.find((x: any) => x.id === original.id);
    expect(item).toMatchObject({ ownedQuantity: 1, acquiredQuantity: 1, missingQuantity: 2 });
    const replace = (path: string, who: string, body: any) => call("post", path + "/replace", who, body);
    const body = { expectedRevision: item.revision, catalogKey: "finance_test_sensor" };
    await replace("/bom/" + item.id, "", body).expect(401);
    await replace("/bom/" + item.id, "sup", body).expect(403);
    await replace("/bom/" + item.id, "c", body).expect(404);
    await replace("/bom/" + randomUUID(), "a", body).expect(404);
    await replace("/bom/" + item.id, "a", { ...body, expectedRevision: item.revision + 1 }).expect(409);
    await replace("/bom/" + item.id, "a", { ...body, catalogKey: "finance_missing_part" }).expect(400);
    await replace("/bom/" + item.id, "a", { ...body, catalogKey: "Not A Key" }).expect(400);
    const unchanged = (await call("get", "/finance", "a").expect(200)).body;
    expect(unchanged.bom.find((x: any) => x.id === item.id)).toMatchObject({ revision: item.revision, isNeeded: true });
    expect(unchanged.bom).toHaveLength(before.bom.length);
    const replacement = (await replace("/bom/" + item.id, "b", body).expect(201)).body;
    const after = (await call("get", "/finance", "a").expect(200)).body;
    expect(after.bom).toHaveLength(before.bom.length + 1);
    expect(after.bom.find((x: any) => x.id === item.id)).toMatchObject({
      isNeeded: false,
      notNeededReason: "Replaced by Finance test temperature sensor",
      acquiredQuantity: 1,
      supplyStatus: "NOT_NEEDED",
    });
    expect(after.bom.find((x: any) => x.id === replacement.id)).toMatchObject({
      catalogKey: "finance_test_sensor",
      name: "Finance test temperature sensor",
      quantityRequired: 2,
      ownedQuantity: 0,
      estimatedUnitPrice: null,
      notes: "Replacement for Analog sensor",
      supplyStatus: "NEEDED",
    });
    expect(after.budget.spent).toBe(before.budget.spent);
    expect(after.expenses).toHaveLength(before.expenses.length);
    expect(Number(after.budget.estimatedKnown)).toBeCloseTo(Number(before.budget.estimatedKnown) - 20, 2);
    expect(after.budget.unpricedItems).toBe(before.budget.unpricedItems + 1);
    await replace("/bom/" + item.id, "a", { ...body, expectedRevision: item.revision + 1 }).expect(404);
    const covered = (
      await call("post", "/bom", "a", { name: "Owned cable", quantityRequired: 2, ownedQuantity: 2, estimatedUnitPrice: "1.00", notes: "" }).expect(201)
    ).body;
    await replace("/bom/" + covered.id, "a", { ...body, expectedRevision: covered.revision }).expect(400);
  });
  it("selects only stored single-unit shop prices in the project currency for the exact catalog component", async () => {
    const variant = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('labassist.price_pipeline','on',true)`;
      return (
        await tx.$queryRaw<{ id: string }[]>`INSERT INTO labassist_student.catalog_part_variants(part_key,manufacturer,model_number,package_or_revision,created_by) VALUES('finance_test_sensor','Finance',${"FT-" + randomUUID()},'TO-92',NULL) RETURNING id`
      )[0].id;
    });
    const outcome = async (shop: string, ago: string, price: string, currency: string, url: string | null, saleQuantity = 1) => {
      const [check] = await db.$queryRaw<{ id: string; observed_at: Date }[]>`INSERT INTO labassist_student.shop_price_checks(shop,observed_at,status,complete,pages_attempted,failure_count) VALUES(${shop},date_trunc('second',now())-${ago}::interval,'SUCCESS',true,1,0) RETURNING id,observed_at`;
      await db.$executeRaw`INSERT INTO labassist_student.shop_price_outcomes(check_id,shop,external_product_id,part_key,variant_id,outcome,price,currency,source_url,observed_at,sale_quantity) VALUES(${check.id}::uuid,${shop},${"ft-" + randomUUID()},'finance_test_sensor',${variant}::uuid,'PRICE_FOUND',${price}::numeric,${currency},${url},${check.observed_at},${saleQuantity})`;
      return check.observed_at;
    };
    const picAt = await outcome("PIC_INDUSTRIAL", "5 hours", "3.10", "ILS", null);
    await outcome("PIC_INDUSTRIAL", "4 hours", "12.00", "ILS", null, 5);
    await outcome("PIC_INDUSTRIAL", "3 hours", "0.90", "USD", "https://picindustrial.com.ps/usd");
    await outcome("TECHNOLAB", "5 hours", "3.40", "ILS", null);
    const start = (await call("get", "/finance").expect(200)).body;
    const item = (
      await call("post", "/bom", "a", { catalogKey: "finance_test_sensor", name: "Finance test temperature sensor", quantityRequired: 2, estimatedUnitPrice: null, notes: "" }).expect(201)
    ).body;
    const manual = (
      await call("post", "/bom", "a", { name: "Unlinked sensor", quantityRequired: 1, estimatedUnitPrice: null, notes: "" }).expect(201)
    ).body;
    const select = (id: string, who: string, body: any) => call("post", "/bom/" + id + "/shop", who, body);
    const pic = { expectedRevision: item.revision, variantId: variant, shop: "PIC_INDUSTRIAL" };
    await select(item.id, "sup", pic).expect(403);
    await select(item.id, "c", pic).expect(404);
    await select(randomUUID(), "a", pic).expect(404);
    await select(item.id, "a", { ...pic, expectedRevision: item.revision + 1 }).expect(409);
    await select(item.id, "a", { ...pic, shop: "OTHER_SHOP" }).expect(400);
    await select(item.id, "a", { ...pic, variantId: randomUUID() }).expect(400);
    await select(manual.id, "a", { ...pic, expectedRevision: manual.revision }).expect(400);
    await call("patch", "/bom/" + manual.id, "a", { name: "Unlinked sensor", quantityRequired: 1, estimatedUnitPrice: null, notes: "", expectedRevision: manual.revision, isNeeded: false, notNeededReason: "Dropped" }).expect(200);
    await select(manual.id, "a", { ...pic, expectedRevision: manual.revision + 1 }).expect(404);
    const read = async () => (await call("get", "/finance", "b").expect(200)).body;
    const find = (f: any) => f.bom.find((x: any) => x.id === item.id);
    expect(find(await read())).toMatchObject({ revision: item.revision, preferredShop: null, estimatedUnitPrice: null });

    await select(item.id, "b", pic).expect(201);
    let f = await read();
    expect(find(f)).toMatchObject({
      preferredShop: "PIC_INDUSTRIAL",
      preferredVariantId: variant,
      estimatedUnitPrice: "3.10",
      referencePriceUrl: "https://picindustrial.com.ps/",
      revision: item.revision + 1,
    });
    expect(new Date(find(f).referencePriceObservedAt).getTime()).toBe(new Date(picAt).getTime());
    expect(f.budget.estimatedKnown).toBe((Number(start.budget.estimatedKnown) + 6.2).toFixed(2));
    expect(f.budget.unpricedItems).toBe(start.budget.unpricedItems);

    await select(item.id, "a", { ...pic, shop: "TECHNOLAB", expectedRevision: item.revision + 1 }).expect(201);
    expect(find(await read())).toMatchObject({ preferredShop: "TECHNOLAB", estimatedUnitPrice: "3.40", referencePriceUrl: "https://technolab.ps/" });
    await outcome("TECHNOLAB", "1 hour", "3.25", "ILS", "https://technolab.ps/detail/ft-sensor");
    await select(item.id, "a", { ...pic, shop: "TECHNOLAB", expectedRevision: item.revision + 2 }).expect(201);
    f = await read();
    expect(find(f)).toMatchObject({ preferredShop: "TECHNOLAB", estimatedUnitPrice: "3.25", referencePriceUrl: "https://technolab.ps/detail/ft-sensor", revision: item.revision + 3 });
    expect(f.budget.estimatedKnown).toBe((Number(start.budget.estimatedKnown) + 6.5).toFixed(2));
    expect(f.budget.spent).toBe(start.budget.spent);

    const edit = { name: "Finance test temperature sensor", quantityRequired: 2, notes: "kept reference", isNeeded: true, notNeededReason: "" };
    await call("patch", "/bom/" + item.id, "a", { ...edit, estimatedUnitPrice: "3.25", expectedRevision: item.revision + 3 }).expect(200);
    expect(find(await read())).toMatchObject({ preferredShop: "TECHNOLAB", referencePriceUrl: "https://technolab.ps/detail/ft-sensor", notes: "kept reference" });
    await call("patch", "/bom/" + item.id, "a", { ...edit, estimatedUnitPrice: "4.00", expectedRevision: item.revision + 4 }).expect(200);
    expect(find(await read())).toMatchObject({ preferredShop: null, preferredVariantId: null, referencePriceUrl: null, referencePriceObservedAt: null, estimatedUnitPrice: "4.00" });
  });
  it("documents finance contracts and makes archived projects read-only", async () => {
    const docs = (await request(app.getHttpServer()).get("/docs-json").expect(200)).body;
    expect(
      docs.paths["/v1/projects/{projectId}/finance"].get.responses["200"].content[
        "application/json"
      ].schema.$ref,
    ).toContain("ProjectFinanceResponse");
    expect(docs.components.schemas.ExpenseDto.properties.requestKey).toBeDefined();
    await db.$executeRaw`UPDATE labassist_student.projects SET status='COMPLETED' WHERE id=${pid}::uuid`;
    expect((await call('get','/finance')).body.readOnly).toBe(true);
    await call('post','/bom','a',{name:'Blocked completed item',quantityRequired:1,estimatedUnitPrice:null,notes:''}).expect(403);
    await db.$executeRaw`UPDATE labassist_student.projects SET status='ARCHIVED' WHERE id=${pid}::uuid`;
    expect((await call("get", "/finance")).body.readOnly).toBe(true);
    await call("post", "/bom/suggestions", "a", {
      items: [{ name: "Blocked", quantity: 1, role: "", reason: "" }],
    }).expect(403);
    await call("put", "/budget", "a", {
      amount: "10.00",
      currency: "ILS",
      expectedRevision: 2,
    }).expect(403);
  });
});
describe("Sprint 2B finance transaction failure translation", () => {
  const student = { id: randomUUID(), role: Role.STUDENT } as any;
  const failing = (error: unknown) => {
    const $transaction = jest.fn(async () => {
      throw error;
    });
    return { service: new ProjectFinanceService({ $transaction } as any), $transaction };
  };
  const pg = (code: string, message = "") => Object.assign(new Error("raw query failed"), { meta: { code, message } });
  it.each([
    ["23505", "", ConflictException],
    ["P0001", "Expense revision conflict", ConflictException],
    ["P0001", "Purchase request key reused", ConflictException],
    ["P0001", "Expense line belongs to another project", BadRequestException],
    ["23503", "", BadRequestException],
    ["23514", "", BadRequestException],
    ["22P02", "", BadRequestException],
    ["22003", "", BadRequestException],
  ])("maps database error %s %s to an HTTP error", async (code, message, expected) => {
    const { service } = failing(pg(code, message));
    await expect(service.read(student, randomUUID())).rejects.toBeInstanceOf(expected);
  });
  it("rethrows unexpected transaction failures unchanged", async () => {
    const lost = new Error("connection terminated");
    await expect(failing(lost).service.voidExpense(student, randomUUID(), randomUUID(), { expectedRevision: 0, reason: "x" })).rejects.toBe(lost);
    const unknownCode = pg("40001");
    await expect(failing(unknownCode).service.budget(student, randomUUID(), { amount: "1.00", currency: "ILS", expectedRevision: null })).rejects.toBe(unknownCode);
  });
  it("rejects non-students before opening a transaction", async () => {
    const { service, $transaction } = failing(new Error("must not run"));
    for (const role of [Role.SUPERVISOR, Role.WORKSHOP_MANAGER, Role.DEPARTMENT_HEAD])
      await expect(service.read({ ...student, role }, randomUUID())).rejects.toBeInstanceOf(ForbiddenException);
    expect($transaction).not.toHaveBeenCalled();
  });
});
