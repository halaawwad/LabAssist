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

describe("structured mentor answers", () => {
  const { validateMentor: v } = require("../../src/learning-hub/mentor-rules");
  const base = { reply: "", outOfScope: false, needsClarification: false, questions: [], findings: [], sourceRefs: [], diagrams: [], checklist: [] };
  const ctx = { sourceIds: new Set(["guide:x"]), sourceText: "", mode: "CHAT", verifiedText: new Map([["guide:x", "pins GPIO4"]]), urls: new Set(["https://ok.example/a"]) };
  const diagram = (pin: string, refs: string[]) => ({ kind: "pinout", title: "t", caption: "", signals: [], legend: [], sourceRefs: refs, edges: [], nodes: [{ id: "m", label: "ESP32", sublabel: "", role: "controller", pins: [{ id: "p", label: pin, function: "" }] }] });

  it("keeps Markdown layout and code indentation, strips invented links and reuses diagram validation", () => {
    const out = v({ ...base, reply: "### A\n- one\n\n```cpp\nif (x) {\n    go();\n}\n```\nhttps://bad.example/y https://ok.example/a", diagrams: [diagram("GPIO4", ["guide:x"]), diagram("D7", []), diagram("D8", []), { kind: "nope" }], checklist: ["Step one", "  "] }, ctx);
    expect(out.reply).toContain("\n    go();");
    expect(out.reply).not.toContain("bad.example");
    expect(out.reply).toContain("https://ok.example/a");
    expect(out.analysis.diagrams.map((d: any) => d.evidence)).toEqual(["verified", "illustrative"]);
    expect(out.analysis.checklist).toEqual(["Step one"]);
  });

  it("adds no visuals for simple or out-of-scope answers and keeps the older shape", () => {
    expect(v({ ...base, reply: "Hi" }, ctx).analysis).toEqual({ outOfScope: false, needsClarification: false, questions: [], findings: [] });
    expect(v({ ...base, reply: "Off topic", outOfScope: true, diagrams: [diagram("GPIO4", ["guide:x"])] }, ctx).analysis.diagrams).toBeUndefined();
    expect(v({ ...base, reply: "Old caller" }, { sourceIds: new Set(), sourceText: "", mode: "CHAT" })!.reply).toBe("Old caller");
  });
});
