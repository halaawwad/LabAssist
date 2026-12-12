import { clarificationAnswer, clipCode, clipLog, insufficientEvidence, validateMentor } from "../../src/learning-hub/mentor-rules";

describe("Sprint 8 Batch 4 mentor rules", () => {
  const ctx = { sourceIds: new Set(["catalog:x"]), sourceText: "runs at 5 V", mode: "TROUBLESHOOT" as const };
  it("masks unsourced values, drops unknown citations and lowers confidence without evidence", () => {
    const out = validateMentor(
      { reply: "Use 5 V, not 9 V.", outOfScope: false, needsClarification: false, questions: [], sourceRefs: ["catalog:x", "made:up"],
        findings: [{ category: "BOGUS", issue: "Reversed LED", evidence: "", correction: "Flip it", confidence: "HIGH", sourceRefs: ["made:up"] }] },
      ctx,
    )!;
    expect(out.reply).toBe("Use 5 V, not [value: check the datasheet].");
    expect(out.sourceRefs).toEqual(["catalog:x"]);
    expect(out.analysis.findings).toEqual([{ category: "OTHER", issue: "Reversed LED", evidence: "", correction: "Flip it", confidence: "LOW", sourceRefs: [] }]);
    expect(validateMentor({ reply: "" }, ctx)).toBeNull();
    expect(validateMentor({ reply: "ok", findings: [{ issue: "x" }] }, { ...ctx, mode: "CHAT" })!.analysis.findings).toEqual([]);
  });
  it("detects missing troubleshooting evidence and clips large inputs", () => {
    expect(insufficientEvidence({ mode: "TROUBLESHOOT", body: "not working", code: "", serialLog: "", images: 0 })).toBe(true);
    expect(insufficientEvidence({ mode: "TROUBLESHOOT", body: "not working", code: "", serialLog: "", images: 1 })).toBe(false);
    expect(insufficientEvidence({ mode: "CHAT", body: "hi", code: "", serialLog: "", images: 0 })).toBe(false);
    expect(clarificationAnswer(true).analysis).toMatchObject({ needsClarification: true, findings: [] });
    expect(clipLog("a".repeat(5000) + "END").endsWith("END")).toBe(true);
    expect(clipCode("b".repeat(7000)).length).toBeLessThan(6100);
  });
});
