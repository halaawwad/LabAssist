import {
  ReportSourceService,
  checkedReview,
  reviewEvidence,
} from "../../src/reports/services/report-source.service";
import { ReportSourceController } from "../../src/reports/controllers/report-source.controller";
import { FINAL_RUBRIC } from "../../src/reports/rubrics/university-2025";
const actor = { id: "student", role: "STUDENT" } as any;
function fixture() {
  const state: any = {
    run: {},
    source: {
      text_content: "[Page 1] Students Supervisor cover.\n[Page 2] Abstract: design and results.",
      sha256: "hash",
    },
    version: true,
    file: {
      content: Buffer.from("%PDF-demo"),
      original_name: "Original.pdf",
      mime_type: "application/pdf",
      sha256: "hash",
      page_count: 50,
      source_url: "source",
    },
  };
  const db: any = {
    $queryRawUnsafe: jest.fn(async (sql: string) =>
      sql.includes("SELECT draft_content AS content")
        ? state.native
          ? [{ content: state.native }]
          : []
        : sql.includes("SELECT i.*")
          ? []
          : sql.includes("original_name")
            ? state.file
              ? [state.file]
              : []
            : sql.includes("SELECT v.id")
              ? state.version
                ? [{ id: "version" }]
                : []
              : sql.includes("SELECT text_content")
                ? state.source
                  ? [state.source]
                  : []
                : sql.includes("INSERT INTO")
                  ? [{ id: "run" }]
                  : state.run.status
                    ? [state.run]
                    : [],
    ),
    $executeRawUnsafe: jest.fn(async (sql: string, data: any) => {
      state.run = sql.includes("SUCCEEDED")
        ? { status: "SUCCEEDED", result: JSON.parse(data) }
        : { status: "FAILED", error: data };
      return 1;
    }),
  };
  const access: any = { scope: jest.fn().mockResolvedValue({ writable: false }) };
  return { state, db, access, service: new ReportSourceService(db, access) };
}
describe("source-backed advisory report review", () => {
  const env = process.env.GROQ_API_KEY;
  afterEach(() => {
    jest.restoreAllMocks();
    if (env === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = env;
  });
  it("selects bounded source evidence and treats unsupported/absent findings as manual checks", () => {
    expect(reviewEvidence("")).toBe("");
    expect(reviewEvidence("[Page 1] Students Supervisor\n[Page 2] Abstract")).toContain("Students");
    expect(
      reviewEvidence("[Page 1] Table of contents Abstract\n[Page 4] Abstract\nbody"),
    ).toContain("[Page 4]");
    expect(() => checkedReview({}, "text")).toThrow();
    const result = checkedReview(
      {
        summary: "Review",
        findings: [
          { criterionId: "cover", status: "present", evidence: "invented", suggestion: "Fix" },
        ],
      },
      "text",
    );
    expect(result.findings[0]).toMatchObject({ status: "needs_manual_check", evidence: "" });
    expect(
      checkedReview(
        {
          summary: "Review",
          findings: [{ criterionId: "cover", status: "partial", evidence: "text" }],
        },
        "text",
      ).findings[0].evidence,
    ).toBe("text");
    expect(
      checkedReview(
        { summary: "Review", findings: [{ criterionId: "cover", status: "missing" }] },
        "text",
      ).findings[0].status,
    ).toBe("needs_manual_check");
    expect(result.findings).toHaveLength(FINAL_RUBRIC.length);
  });
  it("returns the exact original source only within project scope", async () => {
    const { service, access, state } = fixture();
    expect(await service.original(actor, "p", "FINAL")).toMatchObject({
      pages: 50,
      base64: Buffer.from("%PDF-demo").toString("base64"),
    });
    await expect(
      service.original({ ...actor, role: "WORKSHOP_MANAGER" }, "p", "FINAL"),
    ).rejects.toThrow();
    access.scope.mockResolvedValueOnce(null);
    await expect(service.original(actor, "p", "FINAL")).rejects.toThrow();
    await expect(service.original(actor, "p", "INVALID")).rejects.toThrow();
    state.file = null;
    await expect(service.original(actor, "p", "FINAL")).rejects.toThrow();
  });
  it("handles no review, missing versions, cached results and in-flight requests", async () => {
    const { service, state } = fixture();
    expect(await service.review(actor, "p")).toEqual({});
    state.version = false;
    await expect(service.review(actor, "p")).rejects.toThrow();
    state.version = true;
    state.run = { status: "SUCCEEDED", result: { reviewSchema: 2 } };
    expect(await service.run(actor, "p")).toEqual(state.run);
    state.run = { status: "PENDING", createdAt: new Date().toISOString() };
    await expect(service.run(actor, "p")).rejects.toThrow();
    await expect(service.run({ ...actor, role: "SUPERVISOR" }, "p")).rejects.toThrow();
  });
  it("does not manufacture a review when AI configuration or source text is absent", async () => {
    const { service, state } = fixture();
    delete process.env.GROQ_API_KEY;
    await expect(service.run(actor, "p")).rejects.toThrow("configured");
    process.env.GROQ_API_KEY = "test";
    state.source = null;
    await expect(service.run(actor, "p")).rejects.toThrow("text");
  });
  it("persists real advisory output on its immutable version without editing report content", async () => {
    const { service, db } = fixture();
    process.env.GROQ_API_KEY = "test";
    jest.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: JSON.stringify({ summary: "Review", findings: [] }) } }],
      }),
    } as any);
    const run = await service.run(actor, "p");
    expect(run.status).toBe("SUCCEEDED");
    expect(run.result.advisory).toBe(true);
    expect(
      db.$executeRawUnsafe.mock.calls.every(([sql]: [string]) => sql.includes("report_check_runs")),
    ).toBe(true);
  });
  it.each([429, 500])(
    "records provider failure %s and keeps the report unchanged",
    async (status) => {
      const { service, state } = fixture();
      process.env.GROQ_API_KEY = "test";
      jest.spyOn(global, "fetch").mockResolvedValue({ ok: false, status } as any);
      await expect(service.run(actor, "p")).rejects.toThrow("AI ");
      expect(state.run.status).toBe("FAILED");
    },
  );
  it("records invalid model output and network errors without exposing provider details", async () => {
    process.env.GROQ_API_KEY = "test";
    const f = fixture();
    const fetch = jest
      .spyOn(global, "fetch")
      .mockResolvedValue({ ok: true, json: async () => ({}) } as any);
    await expect(f.service.run(actor, "p")).rejects.toThrow("report content was not changed");
    fetch.mockRejectedValueOnce(Error("private provider details"));
    await expect(f.service.run(actor, "p")).rejects.toThrow("report content was not changed");
  });
  it("wires original/read/request routes to the same scoped service", async () => {
    const { service } = fixture();
    const c = new ReportSourceController(service);
    expect(await c.original({ actor }, "p", "FINAL")).toHaveProperty("base64");
    expect(await c.review({ actor }, "p")).toEqual({});
    const run = jest.spyOn(service, "run").mockResolvedValue({ status: "SUCCEEDED" });
    expect(await c.run({ actor }, "p")).toEqual({ status: "SUCCEEDED" });
    expect(run).toHaveBeenCalledWith(actor, "p");
  });
  it("uses a separate slide rubric and cache for presentations", async () => {
    const f = fixture();
    process.env.GROQ_API_KEY = "test";
    jest.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          { message: { content: JSON.stringify({ summary: "Slides review", findings: [] }) } },
        ],
      }),
    } as any);
    expect((await f.service.run(actor, "p", "PRESENTATION")).status).toBe("SUCCEEDED");
    const insert = f.db.$queryRawUnsafe.mock.calls.find(([sql]: [string]) =>
      sql.includes("INSERT INTO"),
    );
    expect(insert[3]).toBe("presentation-advisory-v1");
    expect(await f.service.sections(actor, "p", "FINAL")).toEqual({ sections: [], name: null });
    await expect(f.service.review(actor, "p", "OTHER")).rejects.toThrow();
    f.state.run = {};
    f.state.source.text_content = "[Page 1]";
    await expect(f.service.run(actor, "p")).rejects.toThrow("selectable text");
  });
});

it("requires evidence for positive findings and retains source page locations", () => {
  const result = checkedReview(
    {
      summary: "Missing everything",
      findings: [
        { criterionId: "cover", status: "present", evidence: "University name" },
        { criterionId: "abstract", status: "present", evidence: "" },
        { criterionId: "results", status: "missing" },
      ],
    },
    "[Page 1] University name\n[Page 2] Abstract text",
  );
  expect(result.findings[0]).toMatchObject({ status: "present", pages: [1] });
  expect(result.findings.find((f) => f.criterionId === "abstract")?.status).toBe(
    "needs_manual_check",
  );
  expect(result.summary).not.toContain("Missing everything");
  expect(result.reviewSchema).toBe(2);
});

it.each([true, false])(
  "reviews native text rather than the original PDF and identifies sections (converted=%s)",
  async (converted) => {
    const f = fixture();
    f.state.native = {
      convertedFrom: { sha256: "original" },
      meta: { title: "CropBot" },
      sections: [
        {
          id: "abstract",
          blocks: [
            { kind: "paragraph", text: "Native report content" },
            { kind: "table", rows: [["Voltage", "5 V"]] },
            { kind: "image" },
          ],
        },
      ],
    };
    if (!converted) delete f.state.native.convertedFrom;
    process.env.GROQ_API_KEY = "test";
    jest.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: "Review",
                findings: [
                  {
                    criterionId: "abstract",
                    status: "present",
                    evidence: "Native report content",
                    suggestion: "No change",
                  },
                ],
              }),
            },
          },
        ],
      }),
    } as any);
    const result: any = await f.service.run(actor, "p");
    expect(result.result.findings.find((x: any) => x.criterionId === "abstract")).toMatchObject({
      status: "present",
      pages: [],
      sections: ["abstract"],
    });
    expect(result.result.sourceSha256).not.toBe("original");
    expect(result.result.reviewedCharacters).toBeGreaterThan(20);
  },
);

describe("archived source review provenance", () => {
  beforeEach(() => jest.restoreAllMocks());
  const savedKey = process.env.GROQ_API_KEY;
  afterEach(() => {
    jest.restoreAllMocks();
    if (savedKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = savedKey;
  });
  it("reviews the archived university original instead of its demonstration editor summary", async () => {
    process.env.GROQ_API_KEY = "unit-test";
    const f = fixture();
    f.access.scope.mockResolvedValue({ writable: false, reviewable: false });
    f.state.source = {
      text_content: "[Page 1] Original university source with measured hardware results.",
      sha256: "original-university-hash",
    };
    f.state.native = {
      meta: { title: "Archive" },
      sections: [
        {
          id: "abstract",
          blocks: [{ kind: "paragraph", text: "Demo summary must not be reviewed" }],
        },
      ],
    };
    const fetcher = jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: "Source review",
                findings: [
                  {
                    criterionId: "abstract",
                    status: "present",
                    evidence: "Original university source with measured hardware results.",
                    suggestion: "راجعي التفاصيل",
                  },
                ],
              }),
            },
          },
        ],
      }),
    } as any);
    const result: any = await f.service.run(actor, "p");
    const payload = JSON.parse(fetcher.mock.calls[0][1]!.body as string);
    const input = JSON.parse(payload.messages[1].content);
    expect(input.reportExtracts).toContain("Original university source");
    expect(input.reportExtracts).not.toContain("Demo summary");
    expect(result.result.sourceSha256).toBe("original-university-hash");
    expect(result.result.reviewSchema).toBe(2);
  });
});
