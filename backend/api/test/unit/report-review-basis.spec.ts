import {
  checkedReview,
  checkedGroundedReview,
} from "../../src/reports/services/report-source.service";
import { PRESENTATION_RUBRIC } from "../../src/reports/rubrics/university-2025";

it("binds the stated assessment basis to configured criteria rather than a model-generated grade or accreditation claim", () => {
  const rubric = [["results", "Describe the observed results"]] as const;
  const result = checkedReview(
    {
      summary: "100% ABET approved",
      grade: 100,
      assessmentBasis: { method: "official-certification" },
      findings: [],
    },
    "",
    rubric,
  );
  expect(result.assessmentBasis.criteria).toEqual([
    { id: "results", requirement: "Describe the observed results" },
  ]);
  expect(result.assessmentBasis.method).toBe("criterion-scoped-source-extracts");
  expect(result.assessmentBasis.notEstablished).toEqual(
    expect.arrayContaining([
      "academic-grade",
      "abet-student-outcomes",
      "experimental-validity",
      "full-visual-compliance",
    ]),
  );
  expect(result).not.toHaveProperty("grade");
  expect(result.summary).not.toContain("100%");
  expect(result.findings[0].status).toBe("needs_manual_check");
});

it("describes presentation evidence using its own checklist without assigning a score or certifying layout", () => {
  const result = checkedGroundedReview(
    { summary: "Perfect slides", findings: [] },
    "",
    [],
    PRESENTATION_RUBRIC,
  );
  expect(result.assessmentBasis.criteria.map((c) => c.id)).toEqual(
    PRESENTATION_RUBRIC.map(([id]) => id),
  );
  expect(result.assessmentBasis.notEstablished).toContain("full-visual-compliance");
  expect(result.findings.every((f) => f.status === "needs_manual_check")).toBe(true);
  expect(result).not.toHaveProperty("score");
});
