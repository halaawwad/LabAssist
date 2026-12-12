import {
  checkedConsistency,
  projectMatchPassages,
  renderMatchPassages,
  resolveProjectMatch,
  checkedProjectMatch,
  projectBriefHash,
} from "../../src/reports/services/project-report-match";
const brief = {
  name: "CropBot",
  subtitle: "Agricultural robot",
  abstract: "A robot for detecting plants and selectively spraying crops in agricultural fields.",
};
const drawing =
  "PlanBot converts uploaded images into physical drawings using a pen and motion control.";
const projectEvidence = brief.abstract;
describe("project report relevance evidence guard", () => {
  it("retains an evidenced mismatch even when both projects use robots", () => {
    expect(
      checkedProjectMatch(
        {
          status: "mismatch",
          projectEvidence,
          reportEvidence: drawing,
          explanation: "روبوت رسم مقابل روبوت زراعي",
        },
        brief,
        drawing,
      ),
    ).toMatchObject({ status: "mismatch", reviewScope: "document_only" });
  });
  it("retains supported alignment and permits a changed title", () => {
    const text = "AgriPilot detects plants and selectively sprays crops.";
    expect(
      checkedProjectMatch({ status: "aligned", projectEvidence, reportEvidence: text }, brief, text)
        .status,
    ).toBe("aligned");
  });
  it.each(["aligned", "mismatch"])("rejects invented or missing quotes for %s", (status) => {
    expect(
      checkedProjectMatch(
        { status, projectEvidence, reportEvidence: "invented purpose of a different robot" },
        brief,
        drawing,
      ).status,
    ).toBe("uncertain");
    expect(
      checkedProjectMatch(
        { status, projectEvidence: "invented project description", reportEvidence: drawing },
        brief,
        drawing,
      ).status,
    ).toBe("uncertain");
  });
  it("does not infer the idea from a name or insufficient project description", () => {
    expect(
      checkedProjectMatch(
        { status: "mismatch", projectEvidence, reportEvidence: drawing },
        { ...brief, subtitle: "", abstract: "" },
        drawing,
      ).status,
    ).toBe("uncertain");
    expect(checkedProjectMatch(null, brief, drawing).status).toBe("uncertain");
  });
  it("invalidates comparison cache when project purpose changes", () => {
    expect(projectBriefHash(brief)).not.toBe(projectBriefHash({ ...brief, abstract: drawing }));
  });
});

it("requires two distinct original quotations for an internal inconsistency", () => {
  const a = "The pen is raised and lowered by a servo motor.";
  const b = "The system does not support vertical tool movement.";
  const item = {
    firstEvidence: a,
    secondEvidence: b,
    explanation: "تعارض محتمل",
    suggestion: "وضحي الفرق بين رفع القلم ومحور الرسم",
  };
  expect(checkedConsistency([item], a + " " + b)).toHaveLength(1);
  expect(checkedConsistency([{ ...item, secondEvidence: a }], a)).toEqual([]);
  expect(checkedConsistency([item], a)).toEqual([]);
  expect(checkedConsistency(null, a)).toEqual([]);
});

it("resolves a selected passage to original text instead of trusting a model-retyped quote", () => {
  const text =
    "[Page 1] PlanBot university cover\n[Page 4] iii\nABSTRACT\nPlanBot converts digital images into physical drawings with a pen and motion control.";
  const passages = projectMatchPassages(text);
  const selected = passages.find((p) => p.page === 4)!;
  expect(renderMatchPassages(passages)).toContain(`[Match ${selected.id}] [Page 4]`);
  const result = resolveProjectMatch(
    {
      status: "mismatch",
      reportEvidenceId: selected.id,
      explanation: "روبوت رسم مقابل مشروع زراعي",
    },
    brief,
    passages,
    text,
  );
  expect(result).toMatchObject({
    status: "mismatch",
    reportPage: 4,
    reportEvidence: selected.text,
  });
  expect(
    resolveProjectMatch({ status: "mismatch", reportEvidenceId: "invented" }, brief, passages, text)
      .status,
  ).toBe("uncertain");
});
it("keeps purpose passages bounded and excludes bibliography and contents", () => {
  const text =
    "[Page 1] Cover university name\n[Page 2] Contents\nChapter 1 ........ 7\n[Page 4] Abstract\n" +
    "The system converts digital images into drawings. ".repeat(100) +
    "[Page 46] References\nRobotics textbook bibliography";
  const passages = projectMatchPassages(text);
  expect(passages.length).toBeLessThanOrEqual(8);
  expect(passages.every((p) => p.text.length <= 520 && p.page !== 2 && p.page !== 46)).toBe(true);
  expect(projectMatchPassages("")).toEqual([]);
});
