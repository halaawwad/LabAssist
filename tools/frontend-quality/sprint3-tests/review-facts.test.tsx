import { it, expect } from "vitest";
import { reconcileReview, readableReviewEvidence } from "../../../shared/reports/review-facts";
it("never counts incomplete cover or an overflowing abstract as passed and preserves the saved review", () => {
  const saved = [
    { criterionId: "cover", status: "present", evidence: "Title", suggestion: "None" },
    { criterionId: "abstract", status: "present", evidence: "Text", suggestion: "None" },
    { criterionId: "results", status: "partial", evidence: "Measured", suggestion: "Explain" },
  ];
  const result = reconcileReview(saved, [
    { criterionId: "cover", status: "missing", suggestion: "Set department" },
    { criterionId: "abstract", status: "partial", suggestion: "Two pages" },
  ]);
  expect(result.map((f) => f.status)).toEqual(["missing", "partial", "partial"]);
  expect(saved[0].status).toBe("present");
  expect(result[2]).toBe(saved[2]);
  expect(reconcileReview(saved)).toEqual(saved);
});
it("formats cover evidence without leaking raw metadata and handles incomplete extracts", () => {
  expect(
    readableReviewEvidence(
      "cover",
      '[Section cover] {"title":"CropBot","department":"","students":[{"name":"Noor","number":"12217844"},{}]}',
    ),
  ).toContain("Department: Not provided");
  expect(readableReviewEvidence("cover", '{"title":"CropBot"}')).toContain("Project: CropBot");
  expect(readableReviewEvidence("cover", "{invalid}")).toContain("incomplete");
  expect(readableReviewEvidence("cover", "University cover")).toBe("University cover");
  expect(readableReviewEvidence("abstract", "Original text")).toBe("Original text");
});

it("does not turn insufficient extracts into invented standards or measurements", () => {
  const findings = [
    {
      criterionId: "standards",
      status: "needs_manual_check",
      evidence: "",
      suggestion: "Add ISO 9001",
    },
    {
      criterionId: "results",
      status: "partial",
      evidence: "Actual measured results",
      suggestion: "Discuss the readings",
    },
  ];
  const result = reconcileReview(findings);
  expect(result[0].suggestion).not.toContain("ISO 9001");
  expect(result[0].suggestion).toContain("does not prove");
  expect(result[1]).toBe(findings[1]);
});

it("editor fields cannot erase evidence in an uploaded PDF", () => {
  const saved = [
    {
      criterionId: "disclaimer",
      status: "present",
      evidence: "University liability disclaimer",
      suggestion: "Verified source text",
    },
  ];
  const result = reconcileReview(
    saved,
    [{ criterionId: "disclaimer", status: "missing", suggestion: "Set department" }],
    "uploaded_pdf",
  );
  expect(result[0]).toEqual(saved[0]);
});

it("preserves targeted Arabic manual advice instead of replacing it with a generic fallback", () => {
  const result = reconcileReview(
    [
      {
        criterionId: "results",
        status: "needs_manual_check",
        evidence: "",
        suggestion: "راجعي وحدات القياس وشروط الاختبار في جدول النتائج.",
      },
    ],
    [],
    "uploaded_pdf",
  );
  expect(result[0].suggestion).toBe("راجعي وحدات القياس وشروط الاختبار في جدول النتائج.");
});
