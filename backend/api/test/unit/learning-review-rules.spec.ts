import { clipUnits, contrast, deckUnits, layoutFindings, policyViolation, reportUnits, sanitizeScenes, validateReview, DOCUMENT_MAX } from "../../src/learning-hub/review-rules";

const DOC = "The ESP32 drives the relay. The system is perfectly safe in all conditions.";

describe("Batch 5 reviewer-only policy", () => {
  it.each([
    ["Rewrite it as: \"The relay is driven by GPIO 5.\"", "rewrite"],
    ["Replace the sentence with “The relay switches the pump.”", "rewrite"],
    ["Suggested wording for the abstract follows.", "rewrite"],
    ["You could write that the pump is controlled automatically.", "rewrite"],
    ["Slide 3: Title - Our Results", "rewrite"],
    ["Title: Results and Discussion", "rewrite"],
    ["```cpp\ndigitalWrite(5, HIGH);\n```", "rewrite"],
    ["أعيدي صياغة الجملة لتصبح: «يتحكم النظام بالمضخة»", "rewrite"],
    ["استبدل هذه الجملة بـ «النظام آمن»", "rewrite"],
    ["الصياغة المقترحة هي أن النظام يعمل تلقائيًا", "rewrite"],
    ["يمكنك كتابة أن المضخة تعمل تلقائيًا", "rewrite"],
    ["Your grade would drop because of this.", "grading"],
    ["The report scored 7/10 on clarity.", "grading"],
    ["This affects ABET student outcome 2.", "grading"],
    ["Prepare for defense questions about the relay.", "grading"],
    ["The examiners may ask why you chose this relay.", "grading"],
    ["هذا يؤثر على درجتك النهائية", "grading"],
    ["استعد لأسئلة المناقشة حول المرحل", "grading"],
    ["The font size is too small.", "visual-claim"],
    ["As shown in the image, the wiring is loose.", "visual-claim"],
    ["حجم الخط صغير في هذه الشريحة", "visual-claim"],
    ["State it like “The system waters the plants automatically every morning”.", "generated-text"],
  ])("rejects %s", (text, rule) => expect(policyViolation(text, DOC)).toBe(rule));

  it.each([
    "Check the relay datasheet rating against the pump current and state it.",
    "The claim “the system is perfectly safe in all conditions” is not backed by a test.",
    "3 out of 10 trials failed according to the table; explain why.",
    "Explain how the F1 score was computed.",
    "Use a food-grade tube rating if your sources specify one.",
    "تحقق من تيار المضخة مقارنة بقدرة المرحل واذكر مصدر القيمة.",
    "Reorganize the results so that each test follows its method.",
  ])("allows reviewer guidance: %s", (text) => expect(policyViolation(text, DOC)).toBeNull());

  it("computes certainty server-side and drops unknown units", () => {
    const units = reportUnits({ meta: { title: "T", students: [{ name: "Secret Name", number: "123" }] }, sections: [{ id: "results", title: "Results", blocks: [{ kind: "paragraph", text: DOC }] }] });
    expect(units.map((u) => u.text).join(" ")).not.toMatch(/Secret Name|123/);
    const sources = [{ id: "bom:1", type: "bom" as const, title: "Relay" }];
    const v = validateReview(
      {
        summary: "s",
        alignment: { status: "ALIGNED", explanation: "e", sourceRefs: [] },
        findings: [
          { unitId: "results", category: "TECHNICAL", severity: "HIGH", quote: "perfectly safe in all conditions", issue: "i", whyItMatters: "w", howToAddress: "h", sourceRefs: ["bom:1"] },
          { unitId: "results", category: "TECHNICAL", severity: "HIGH", quote: "perfectly safe in all conditions", issue: "i", whyItMatters: "w", howToAddress: "h", sourceRefs: [] },
          { unitId: "nope", category: "LANGUAGE", severity: "LOW", quote: "", issue: "i", whyItMatters: "w", howToAddress: "h", sourceRefs: [] },
          { unitId: "results", category: "VISUAL_DESIGN", severity: "LOW", quote: "", issue: "i", whyItMatters: "w", howToAddress: "h", sourceRefs: [] },
        ],
      },
      { kind: "FINAL", units, sources, projectText: "Relay", language: "en" },
    )!;
    expect(v.findings.map((f) => f.certainty)).toEqual(["VERIFIED", "UNCERTAIN"]);
    expect(v.removed).toBe(2);
    expect(v.alignment.status).toBe("UNCERTAIN");
  });

  it("reports truncation instead of claiming full coverage", () => {
    const big = Array.from({ length: 10 }, (_, i) => ({ id: `s${i}`, title: `S${i}`, slideNumber: null, text: "x".repeat(5000) }));
    const { sent, truncated } = clipUnits(big);
    expect(truncated).toBe(true);
    expect(sent.reduce((n, u) => n + u.text.length, 0)).toBeLessThanOrEqual(DOCUMENT_MAX);
  });
});

describe("Batch 5 presentation layout analysis", () => {
  const content = { title: "Deck", slides: [{ id: "a", title: "Results", body: "Pump switches reliably with the relay board", kicker: "", caption: "", notes: "" }] };
  const scene = (o: Record<string, unknown>) => [{ width: 960, height: 540, background: "#ffffff", objects: [{ kind: "text", x: 40, y: 20, w: 880, h: 80, text: "Results", size: 40, color: "#111111", bold: true }, { kind: "text", x: 40, y: 140, w: 880, h: 80, text: "Pump switches reliably with the relay board", size: 24, color: "#222222", ...o }] }];

  it("measures WCAG contrast", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 0);
    expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 1);
  });
  it("accepts only layout data that belongs to the saved deck", () => {
    expect(sanitizeScenes(scene({}), content)).not.toBeNull();
    expect(sanitizeScenes(scene({ text: "Totally different generated content appears here" }), content)).toBeNull();
    expect(sanitizeScenes([...scene({}), ...scene({})], content)).toBeNull();
    expect(sanitizeScenes([{ width: "x", height: 540, objects: [] }], content)).toBeNull();
  });
  it("flags contrast, small text, off-canvas and overlap with slide numbers; clean slides stay clean", () => {
    expect(layoutFindings(sanitizeScenes(scene({}), content)!, "en")).toEqual([]);
    const bad = layoutFindings(sanitizeScenes(scene({ color: "#eeeeee", size: 11, x: 40, y: 30, w: 1000 }), content)!, "en");
    const issues = bad.map((f) => f.issue).join(" ");
    expect(issues).toMatch(/contrast/i);
    expect(issues).toMatch(/px/);
    expect(issues).toMatch(/beyond the slide edge/);
    expect(issues).toMatch(/overlap/);
    expect(bad.every((f) => f.basis === "LAYOUT" && f.slideNumber === 1 && f.category === "VISUAL_DESIGN")).toBe(true);
    expect(layoutFindings(sanitizeScenes(scene({ color: "#eeeeee" }), content)!, "ar")[0]!.issue).toMatch(/تباين/);
  });
  it("numbers slides from the saved deck", () => {
    expect(deckUnits(content)).toEqual([expect.objectContaining({ id: "slide-1", slideNumber: 1, title: "Results" })]);
  });
});
