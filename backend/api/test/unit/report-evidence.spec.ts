import {
  sectionHeading,
  evidenceMatchesCriterion,
} from "../../src/reports/services/report-evidence";
import { reportResponseFormat } from "../../src/reports/services/report-review-prompt";
import {
  chunkReport,
  retrieveEvidence,
  structuralChecks,
  checkLayout,
  tokens,
} from "../../src/reports/services/report-evidence";

describe("local report evidence pipeline", () => {
  it("preserves page, section and source offsets while reaching late-page text", () => {
    const text =
      "[Page 1] " +
      "filler ".repeat(500) +
      "Measured accuracy results 93 percent.\n[Section abstract] مشروع ملخص";
    const chunks = chunkReport(text);
    expect(chunks.length).toBeGreaterThan(3);
    chunks.forEach((c) => expect(text.slice(c.offset, c.offset + c.text.length)).toBe(c.text));
    expect(chunks.at(-1)?.section).toBe("abstract");
    const r = retrieveEvidence(text, [["results", "measured accuracy results"]]);
    expect(r.text).toContain("Measured accuracy results 93 percent");
    expect(r.manifest.selections[0].chunkIds.length).toBeGreaterThan(0);
  });
  it("handles empty, unmarked, multilingual and invalid chunk inputs", () => {
    expect(retrieveEvidence("").text).toBe("");
    expect(chunkReport("plain text")[0].text).toBe("plain text");
    expect(tokens("مُلخّص ABSTRACT")).toEqual(["ملخص", "abstract"]);
    expect(() => chunkReport("x", 100)).toThrow();
    expect(() => chunkReport("x", 300, 300)).toThrow();
    expect(() => chunkReport("x", 300, -1)).toThrow();
  });
  it("does not retrieve an index as evidence of a body section", () => {
    const r = retrieveEvidence(
      "[Page 1] University\n[Page 2] Table of contents Abstract Methodology Results\n[Page 8] Methodology\nRepeatable apparatus procedures",
      [["methodology", "methodology apparatus procedures"]],
    );
    const ids = r.manifest.selections[0].chunkIds;
    expect(r.manifest.chunks.filter((c) => ids.includes(c.id)).map((c) => c.page)).toEqual([8]);
  });
  it("uses section identity and respects strict evidence budgets", () => {
    const r = retrieveEvidence(
      "[Section methodology] " + "device ".repeat(300) + "[Section results] Measured results",
      [["methodology", "methodology"]],
      1500,
    );
    expect(r.text.length).toBeLessThanOrEqual(1500);
    expect(r.manifest.selections[0].chunkIds.length).toBeGreaterThan(0);
    expect(r.manifest.truncated).toBe(true);
    expect(retrieveEvidence("[Page 1] body", [], 0).text).toBe("");
  });
  it("keeps missing extraction and uncertain absence out of confirmed deficiencies", () => {
    const c = structuralChecks("[Page 1] University\n[Page 2] \n[Page 3] Abstract design");
    expect(c.find((c) => c.id === "section:abstract")?.status).toBe("detected");
    expect(c.find((c) => c.id === "section:disclaimer")?.status).toBe("needs_manual_check");
    expect(c.find((c) => c.id === "text-extraction")?.pages).toContain(2);
    expect(c.find((c) => c.id === "pagination-and-index")?.status).toBe("needs_manual_check");
    expect(structuralChecks("").find((c) => c.id === "text-extraction")?.status).toBe(
      "needs_manual_check",
    );
    expect(
      structuralChecks("[Section abstract] " + "Content ".repeat(20)).find(
        (c) => c.id === "text-extraction",
      )?.status,
    ).toBe("detected");
  });
  it("measures page size and boundary overflow without claiming complete formatting approval", () => {
    expect(checkLayout([]).every((c) => c.status === "needs_manual_check")).toBe(true);
    const checks = checkLayout([
      {
        page: 1,
        width: 595.28,
        height: 841.89,
        textItems: [{ text: "OK", x: 55, y: 200, width: 100, height: 12 }],
      },
      {
        page: 2,
        width: 600,
        height: 600,
        textItems: [{ text: "Overflow", x: -10, y: 20, width: 50, height: 12 }],
      },
    ]);
    expect(checks.every((c) => c.status === "warning" && c.pages[0] === 2)).toBe(true);
    expect(
      checkLayout([{ page: 1, width: 595.28, height: 841.89, textItems: [] }]).every(
        (c) => c.status === "detected",
      ),
    ).toBe(true);
  });
});

it("requires an evidence and actionable suggestion field in each supported-model finding", () => {
  const format: any = reportResponseFormat([["abstract", "Explain results"]], "openai/gpt-oss-20b");
  expect(format.type).toBe("json_schema");
  expect(format.json_schema.strict).toBe(true);
  expect(format.json_schema.schema.properties.findings.items.required).toEqual([
    "criterionId",
    "status",
    "evidence",
    "evidenceId",
    "suggestion",
    "issueType",
    "issueEvidence",
  ]);
  expect(format.json_schema.schema.properties.findings.items.properties.criterionId.enum).toEqual([
    "abstract",
  ]);
  expect(reportResponseFormat([], "custom-model")).toEqual({ type: "json_object" });
});

it("keeps overlap chunks on word boundaries instead of cutting cited words", () => {
  const text =
    "[Section methodology] " +
    "Calibration procedures describe repeated measurements and safety precautions. ".repeat(40);
  const chunks = chunkReport(text, 220, 40);
  chunks.forEach((c) => {
    const start = c.offset;
    expect(start === 0 || /\s/.test(text[start]) || /\s/.test(text[start - 1])).toBe(true);
    expect(c.text.length).toBeLessThanOrEqual(220);
  });
});

it("tracks chapter headings across pages and excludes bibliography mentions from standards", () => {
  const text =
    "[Page 1] Cover\n[Page 22] 3 METHODOLOGY\n3.1 System Requirements\n[Page 23] 3.2 Design Constraints\nThe budget and mounting space were limited.\n[Page 24] Further trade-offs were considered.\n[Page 55] 4 RESULTS AND ANALYSIS\nMeasured accuracy was 93%.\n[Page 68] REFERENCES\nIEEE 1234 reference only.";
  const chunks = chunkReport(text);
  expect(chunks.find((c) => c.page === 24)?.section).toBe("methodology");
  expect(sectionHeading("2 THEORETICAL BACKGROUND PREVIOUS WORK")).toBe("background");
  expect(sectionHeading("4.1 Introduction")).toBeUndefined();
  const standards = retrieveEvidence(text, [["standards", "Applied IEEE standards"]]);
  expect(
    standards.manifest.selections[0].chunkIds.every(
      (id) => standards.manifest.chunks.find((c) => c.id === id)?.page !== 68,
    ),
  ).toBe(true);
  expect(structuralChecks(text).find((c) => c.id === "section:standards")?.status).toBe(
    "needs_manual_check",
  );
});
it("rejects unrelated quotations even when they are verbatim", () => {
  expect(
    evidenceMatchesCriterion(
      "constraints",
      "The system shall distribute control tasks.",
      "Methodology",
    ),
  ).toBe(false);
  expect(
    evidenceMatchesCriterion("constraints", "Battery capacity limited runtime.", "Methodology"),
  ).toBe(true);
  expect(
    evidenceMatchesCriterion("results", "This chapter presents experimental results.", "Results"),
  ).toBe(false);
  expect(evidenceMatchesCriterion("results", "Measured accuracy was 93%.", "Results")).toBe(true);
  expect(evidenceMatchesCriterion("figures", "Table 2: Results", "Report")).toBe(false);
  expect(evidenceMatchesCriterion("tables", "Table 2: Results", "Report")).toBe(true);
  expect(evidenceMatchesCriterion("standards", "IEEE 1234", "[Page 68] REFERENCES")).toBe(false);
});

it("does not mistake a contents entry for a chapter start or carry an index across missing pages", () => {
  expect(sectionHeading("5 DISCUSSION . . . . . . 50")).toBeUndefined();
  const chunks = chunkReport(
    "[Page 5] TABLE OF CONTENTS\n[Page 6] 5 DISCUSSION . . . . 50\n[Page 9] Apparatus and repeatable procedures.",
  );
  expect(chunks.find((c) => c.page === 6)?.section).toBe("contents");
  expect(chunks.find((c) => c.page === 9)?.section).toBeUndefined();
});

it("does not call a functional requirement an engineering standard", () => {
  expect(
    evidenceMatchesCriterion(
      "standards",
      "The system shall distribute control tasks.",
      "Methodology",
    ),
  ).toBe(false);
  expect(
    evidenceMatchesCriterion(
      "standards",
      "We applied IEEE 802.11 for wireless communication.",
      "Standards",
    ),
  ).toBe(true);
});

it("recognizes roman front matter and chapter title lines without treating subsection intros as chapters", () => {
  expect(sectionHeading("i\nACKNOWLEDGMENT\nThanks to our supervisor")).toBe("acknowledgment");
  expect(sectionHeading("ii\nDISCLAIMER\nUniversity disclaimer")).toBe("disclaimer");
  expect(sectionHeading("iii\nABSTRACT\nA drawing robot")).toBe("abstract");
  expect(sectionHeading("7\nChapter 1\nIntroduction\nObjectives")).toBe("introduction");
  expect(sectionHeading("15\nChapter 3\nSystem Design and Implementation")).toBe("methodology");
  expect(sectionHeading("4.1 Introduction")).toBeUndefined();
});

it("does not mistake a short background subsection heading for substantive literature evidence", () => {
  expect(
    evidenceMatchesCriterion(
      "background",
      "Background and Motivation 1.1",
      "[Page 8] Background and Motivation 1.1",
    ),
  ).toBe(false);
});
