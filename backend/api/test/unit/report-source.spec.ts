import { projectBriefHash } from "../../src/reports/services/project-report-match";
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
      sql.includes("SELECT name,subtitle,abstract")
        ? [
            {
              name: "CropBot",
              subtitle: "Agricultural robot",
              abstract:
                "A robot for detecting plants and selectively spraying crops in agricultural fields.",
            },
          ]
        : sql.includes("SELECT draft_content AS content")
          ? state.native
            ? [{ content: state.native }]
            : []
          : sql.includes("AS source_id")
            ? state.reference ? [{ source_id: state.reference }] : []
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
    state.file.content = Buffer.alloc(0);
    await expect(service.original(actor, "p", "FINAL")).rejects.toThrow("registered original document is missing");
    state.file.content = Buffer.from("%PDF-demo");
    await expect(
      service.original({ ...actor, role: "WORKSHOP_MANAGER" }, "p", "FINAL"),
    ).rejects.toThrow();
    access.scope.mockResolvedValueOnce(null);
    await expect(service.original(actor, "p", "FINAL")).rejects.toThrow();
    await expect(service.original(actor, "p", "INVALID")).rejects.toThrow();
    state.file = null;
    await expect(service.original(actor, "p", "FINAL")).resolves.toEqual({ available: false });
    state.reference = "missing-import";
    await expect(service.original(actor, "p", "FINAL")).rejects.toThrow("registered original document is missing");
  });
  it("handles no review, missing versions, cached results and in-flight requests", async () => {
    const { service, state } = fixture();
    expect(await service.review(actor, "p")).toEqual({});
    state.version = false;
    await expect(service.review(actor, "p")).rejects.toThrow();
    state.version = true;
    process.env.GROQ_API_KEY = "test";
    state.run = {
      status: "SUCCEEDED",
      result: {
        reviewSchema: 2,
        pipelineVersion: "report-evidence-grounded-v8",
        sourceSha256: "hash",
        projectMatch: { version: "project-match-v2" },
        projectBriefHash: projectBriefHash({
          name: "CropBot",
          subtitle: "Agricultural robot",
          abstract:
            "A robot for detecting plants and selectively spraying crops in agricultural fields.",
        }),
      },
    };
    expect(await service.run(actor, "p")).toEqual({
      ...state.run,
      result: { ...state.run.result, projectContextChanged: false },
    });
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
            {
              kind: "paragraph",
              text: "Native report content describes an agricultural robot that detects plants and applies targeted treatment. The system combines sensing, computer vision and controlled movement, and the report summarizes its design and experimental observations.",
            },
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
                    evidence: "",
                    evidenceId: "evidence-1",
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

describe("provider-independent document inspection", () => {
  it("runs local checks without an API key, provider request or database mutation", async () => {
    const f = fixture();
    delete process.env.GROQ_API_KEY;
    const fetcher = jest.spyOn(global, "fetch");
    try {
      const result = await f.service.analysis(actor, "p");
      expect(result.externalProviderUsed).toBe(false);
      expect(result.retrieval.method).toBe("BM25");
      expect(result.independentChecks.length).toBeGreaterThan(17);
      expect(fetcher).not.toHaveBeenCalled();
      expect(f.db.$executeRawUnsafe).not.toHaveBeenCalled();
      expect(await new ReportSourceController(f.service).analysis({ actor }, "p")).toHaveProperty(
        "sourceSha256",
        "hash",
      );
      await expect(f.service.analysis(actor, "p", "OTHER")).rejects.toThrow();
    } finally {
      fetcher.mockRestore();
    }
  });
  it("invalidates cached reviews after the source changes and retains local provenance", async () => {
    const f = fixture();
    process.env.GROQ_API_KEY = "test";
    f.state.run = {
      status: "SUCCEEDED",
      result: {
        reviewSchema: 2,
        pipelineVersion: "report-evidence-grounded-v8",
        sourceSha256: "old-hash",
      },
    };
    const fetcher = jest.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: JSON.stringify({ summary: "Review", findings: [] }) } }],
      }),
    } as any);
    try {
      const result = await f.service.run(actor, "p");
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(result.result.pipelineVersion).toBe("report-evidence-grounded-v8");
      expect(result.result.sourceSha256).toBe("hash");
      expect(result.result.independentChecks.length).toBeGreaterThan(0);
    } finally {
      fetcher.mockRestore();
    }
  });
});

it("does not expose the current student draft to a supervisor through local analysis", async () => {
  const f = fixture();
  f.state.native = {
    meta: { title: "Unsubmitted private draft" },
    sections: [{ id: "abstract", blocks: [{ text: "Private student edits" }] }],
  };
  await f.service.analysis({ id: "supervisor", role: "SUPERVISOR" } as any, "p");
  const queries = f.db.$queryRawUnsafe.mock.calls.map(([sql]: [string]) => sql);
  expect(
    queries.some((sql: string) =>
      sql.includes("SELECT name,subtitle,abstract")
        ? [
            {
              name: "CropBot",
              subtitle: "Agricultural robot",
              abstract:
                "A robot for detecting plants and selectively spraying crops in agricultural fields.",
            },
          ]
        : sql.includes("SELECT draft_content AS content"),
    ),
  ).toBe(false);
  expect(
    queries.some(
      (sql: string) => sql.includes("SELECT v.content") && sql.includes("state='SUBMITTED'"),
    ),
  ).toBe(true);
});

it("keeps the provider payload bounded and retains local checks outside the model request", async () => {
  const f = fixture();
  process.env.GROQ_API_KEY = "test";
  f.state.source.text_content =
    "[Page 1] University report.\n[Page 8] Results " +
    "measured accuracy experiments ".repeat(3000);
  const fetcher = jest.spyOn(global, "fetch").mockResolvedValue({
    ok: true,
    json: async () => ({
      choices: [{ message: { content: JSON.stringify({ summary: "Review", findings: [] }) } }],
    }),
  } as any);
  try {
    const result = await f.service.run(actor, "p");
    const payload = JSON.parse(fetcher.mock.calls[0][1]!.body as string);
    const input = JSON.parse(payload.messages[1].content);
    expect(input.reportExtracts.length).toBeLessThanOrEqual(22000);
    expect(input).not.toHaveProperty("independentChecks");
    expect(input).not.toHaveProperty("retrievedEvidence");
    expect(result.result.independentChecks.length).toBeGreaterThan(0);
  } finally {
    fetcher.mockRestore();
  }
});
it.each([429, 413])(
  "preserves provider limit status %s without exposing its response",
  async (status) => {
    const f = fixture();
    process.env.GROQ_API_KEY = "test";
    const fetcher = jest.spyOn(global, "fetch").mockResolvedValue({ ok: false, status } as any);
    try {
      await expect(f.service.run(actor, "p")).rejects.toMatchObject({ status });
    } finally {
      fetcher.mockRestore();
    }
  },
);

it("uses the uploaded PDF as source of truth after conversion, not blank editor metadata", async () => {
  const f = fixture();
  const sha = "a".repeat(64);
  f.state.native = {
    convertedFrom: { sha256: sha },
    meta: { department: "" },
    sections: [{ id: "disclaimer", blocks: [{ text: "Converted draft" }] }],
  };
  f.state.file = {
    ...f.state.file,
    sha256: sha,
    text_content:
      "[Page 3] University liability disclaimer: the university assumes no responsibility.",
  };
  const result = await f.service.analysis(actor, "p");
  expect(result.reviewSource).toBe("uploaded_pdf");
  expect(result.sourceSha256).toBe(sha);
  const call = f.db.$queryRawUnsafe.mock.calls.find(([sql]: [string]) =>
    sql.includes("FROM labassist_student.report_imports WHERE"),
  );
  expect(call.slice(1)).toEqual(["p", "FINAL", sha]);
});
it("does not infer missing methodology or conclusions from an unrelated partial excerpt", () => {
  const r = checkedReview(
    {
      summary: "Review",
      findings: [
        {
          criterionId: "methodology",
          status: "partial",
          evidence: "Mounting space was limited.",
          suggestion: "Add all apparatus and procedures",
        },
      ],
    },
    "[Page 4] Mounting space was limited.",
  );
  const f = r.findings.find((f) => f.criterionId === "methodology")!;
  expect(f.status).toBe("needs_manual_check");
  expect(f.suggestion).not.toContain("Add all");
});
it("requires exact positive evidence of an issue before keeping an improvement verdict", () => {
  const evidence = "[Section abstract] See Figure 2 for the results.";
  const r = checkedReview(
    {
      summary: "Review",
      findings: [
        {
          criterionId: "abstract",
          status: "partial",
          evidence: "See Figure 2 for the results.",
          suggestion: "Avoid figure references in the abstract",
          issueType: "abstract_cross_reference",
          issueEvidence: "See Figure 2 for the results.",
        },
      ],
    },
    evidence,
  );
  expect(r.findings.find((f) => f.criterionId === "abstract")).toMatchObject({
    status: "partial",
    issueEvidence: "See Figure 2 for the results.",
  });
  const invalid = checkedReview(
    {
      summary: "Review",
      findings: [
        {
          criterionId: "abstract",
          status: "partial",
          evidence: "See Figure 2 for the results.",
          issueType: "abstract_cross_reference",
          issueEvidence: "invented",
        },
      ],
    },
    evidence,
  );
  expect(invalid.findings.find((f) => f.criterionId === "abstract")?.status).toBe(
    "needs_manual_check",
  );
});

it("does not attach a defect from another page to an otherwise supported abstract", () => {
  const r = checkedReview(
    {
      summary: "Review",
      findings: [
        {
          criterionId: "abstract",
          status: "partial",
          evidence: "The abstract explains the robot.",
          issueType: "abstract_cross_reference",
          issueEvidence: "See Figure 2.",
        },
      ],
    },
    "[Page 13] The abstract explains the robot.\n[Page 14] Introduction. See Figure 2.",
  );
  expect(r.findings.find((f) => f.criterionId === "abstract")?.status).toBe("needs_manual_check");
});
it("accepts an explicit incomplete-procedure statement but not a generic negative phrase", () => {
  const quote = "No procedure is described in this draft.";
  const r = checkedReview(
    {
      summary: "Review",
      findings: [
        {
          criterionId: "methodology",
          status: "partial",
          evidence: quote,
          issueEvidence: quote,
          issueType: "explicit_incomplete",
          suggestion: "Describe the actual procedure",
        },
      ],
    },
    "[Page 4] " + quote,
  );
  expect(r.findings.find((f) => f.criterionId === "methodology")?.status).toBe("partial");
  const other = "لم يتم تغيير إعدادات الجهاز أثناء القياس.";
  const result = checkedReview(
    {
      summary: "Review",
      findings: [
        {
          criterionId: "methodology",
          status: "partial",
          evidence: other,
          issueEvidence: other,
          issueType: "other",
        },
      ],
    },
    "[Page 4] " + other,
  );
  expect(result.findings.find((f) => f.criterionId === "methodology")?.status).toBe(
    "needs_manual_check",
  );
});

it("does not accept an actual requirement sentence as evidence of constraints or a chapter introduction as results", () => {
  const text =
    "[Page 23] The system shall distribute control tasks.\n[Page 55] This chapter presents experimental results.";
  const r = checkedReview(
    {
      summary: "Review",
      findings: [
        {
          criterionId: "constraints",
          status: "present",
          evidence: "The system shall distribute control tasks.",
        },
        {
          criterionId: "results",
          status: "present",
          evidence: "This chapter presents experimental results.",
        },
      ],
    },
    text,
  );
  for (const id of ["constraints", "results"])
    expect(r.findings.find((f) => f.criterionId === id)).toMatchObject({
      status: "needs_manual_check",
      evidence: "",
      pages: [],
    });
});

it("marks saved project comparison stale after the server-owned idea changes", async () => {
  const f = fixture();
  f.state.run = {
    status: "SUCCEEDED",
    result: { projectMatch: { version: "project-match-v2" }, projectBriefHash: "old-description" },
  };
  expect((await f.service.review(actor, "p")).result.projectContextChanged).toBe(true);
});
it("persists grounded mismatch separately from general university findings", async () => {
  const f = fixture();
  const report =
    "PlanBot converts uploaded images into physical drawings using a pen and motion control.";
  f.state.source.text_content = "[Page 1] " + report;
  process.env.GROQ_API_KEY = "test";
  const fetcher = jest.spyOn(global, "fetch").mockResolvedValue({
    ok: true,
    json: async () => ({
      choices: [
        {
          message: {
            content: JSON.stringify({
              summary: "Review",
              findings: [],
              projectMatch: {
                status: "mismatch",
                projectEvidence:
                  "A robot for detecting plants and selectively spraying crops in agricultural fields.",
                reportEvidenceId: "match-1",
                explanation: "الغرض مختلف",
              },
            }),
          },
        },
      ],
    }),
  } as any);
  try {
    const review = await f.service.run(actor, "p");
    expect(review.result.projectMatch).toMatchObject({
      status: "mismatch",
      reviewScope: "document_only",
    });
    expect(
      JSON.parse(JSON.parse(fetcher.mock.calls[0][1]!.body as string).messages[1].content)
        .projectBrief.name,
    ).toBe("CropBot");
  } finally {
    fetcher.mockRestore();
    delete process.env.GROQ_API_KEY;
  }
});

it("keeps unknown provider labels advisory instead of accepting them as evidence", () => {
  const text = "[Page 4] No procedure is described in this draft.";
  const result = checkedReview(
    {
      summary: "Review",
      findings: [
        {
          criterionId: "methodology",
          status: "partial",
          evidence: "No procedure is described in this draft.",
          issueEvidence: "No procedure is described in this draft.",
          issueType: "unknown_label",
        },
        {
          criterionId: "background",
          status: "complete",
          evidence: "No procedure is described in this draft.",
        },
      ],
    },
    text,
  );
  expect(result.findings.find((f) => f.criterionId === "methodology")?.status).toBe(
    "needs_manual_check",
  );
  expect(result.findings.find((f) => f.criterionId === "background")?.status).toBe(
    "needs_manual_check",
  );
});

it("reuses a validated project match only under the same project, source and brief fingerprints", async () => {
  const f = fixture(),
    sourceHash = "a".repeat(64),
    briefHash = "b".repeat(64);
  const match = {
    version: "project-match-v2",
    status: "aligned",
    projectEvidence: "Original agricultural brief",
    reportEvidence: "Original agricultural report",
  };
  const original = f.db.$queryRawUnsafe;
  f.db.$queryRawUnsafe = jest.fn(async (sql: string, ...args: any[]) =>
    sql.includes("AS match FROM") ? [{ match }] : original(sql, ...args),
  );
  const found = await (f.service as any).priorProjectMatch("p", "FINAL", sourceHash, briefHash);
  expect(found).toEqual(match);
  const call = f.db.$queryRawUnsafe.mock.calls.find((x: any[]) => x[0].includes("AS match FROM"));
  expect(call.slice(1)).toEqual(["p", "FINAL", sourceHash, briefHash, "project-match-v2"]);
  expect(call[0]).toContain("d.project_id=$1::uuid");
  expect(call[0]).toContain("sourceSha256");
  expect(call[0]).toContain("projectBriefHash");
  expect(await (f.service as any).priorProjectMatch("p", "FINAL", "bad", briefHash)).toBeNull();
});
it("restores an established identity decision in a saved uncertain content review", async () => {
  const f = fixture();
  const sourceHash = "c".repeat(64);
  const brief = {
    name: "CropBot",
    subtitle: "Agricultural robot",
    abstract: "A robot for detecting plants and selectively spraying crops in agricultural fields.",
  };
  f.state.run = {
    status: "SUCCEEDED",
    result: {
      projectMatch: { version: "project-match-v2", status: "uncertain" },
      sourceSha256: sourceHash,
      projectBriefHash: projectBriefHash(brief),
    },
  };
  const original = f.db.$queryRawUnsafe;
  f.db.$queryRawUnsafe = jest.fn(async (sql: string, ...args: any[]) =>
    sql.includes("AS match FROM")
      ? [{ match: { version: "project-match-v2", status: "aligned" } }]
      : original(sql, ...args),
  );
  expect((await f.service.review(actor, "p")).result.projectMatch.status).toBe("aligned");
  expect(f.state.run.result.projectMatch.status).toBe("uncertain");
});
