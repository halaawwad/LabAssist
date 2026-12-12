import { describe, expect, it } from "vitest";
import { resolveReportFinding, resolveSlideFinding } from "../../../shared/learning-hub/review-location";
import type { DocumentReviewFinding } from "../../../shared/contracts/learning-hub";
const finding = (patch: Partial<DocumentReviewFinding> = {}): DocumentReviewFinding => ({ id: "f", category: "TECHNICAL", severity: "HIGH", certainty: "VERIFIED", basis: "AI", sectionId: "method", sectionTitle: "Methods", slideNumber: null, quote: "Pump uses 5 V", issue: "issue", whyItMatters: "why", howToAddress: "action", sources: [], ...patch });
const sections = [{ id: "method", title: "Methods", blocks: [{ id: "h", kind: "heading", text: "Background" }, { id: "p1", kind: "paragraph", text: "First paragraph." }, { id: "p2", kind: "paragraph", text: "Pump uses 5 V safely." }] }];
describe("review navigation from saved locations", () => {
  it("finds the exact unique quote and counts paragraphs rather than all block types", () => {
    expect(resolveReportFinding(finding(), sections)).toEqual({ sectionId: "method", sectionTitle: "Methods", blockId: "p2", paragraph: 2, offset: 0, quote: "Pump uses 5 V" });
  });
  it("falls back to the section for missing, edited, ambiguous or repeated quotes", () => {
    for (const quote of ["", "pump uses 5 V", "not here"]) expect(resolveReportFinding(finding({ quote }), sections)).toEqual({ sectionId: "method", sectionTitle: "Methods" });
    expect(resolveReportFinding(finding(), [{ ...sections[0]!, blocks: [...sections[0]!.blocks, { id: "p3", kind: "paragraph", text: "Pump uses 5 V" }] }])).toEqual({ sectionId: "method", sectionTitle: "Methods" });
    expect(resolveReportFinding(finding(), [{ ...sections[0]!, blocks: [...sections[0]!.blocks, { id: "h2", kind: "heading", text: "Pump uses 5 V" }] }])).toEqual({ sectionId: "method", sectionTitle: "Methods" });
    expect(resolveReportFinding(finding(), [{ ...sections[0]!, blocks: [...sections[0]!.blocks, { id: "t", kind: "table", text: "", rows: [["Pump uses 5 V"]] }] }])).toEqual({ sectionId: "method", sectionTitle: "Methods" });
    expect(resolveReportFinding(finding({ sectionId: "removed" }), sections)).toBeNull();
    expect(resolveReportFinding(finding({ sectionId: "cover" }), sections)).toEqual({ sectionId: "cover", sectionTitle: "Cover" });
  });
  it("selects only a verified slide, highlights one matching object, and rejects stale or changed slides", () => {
    const f = finding({ sectionId: null, slideNumber: 2, sectionTitle: "Results" });
    const slides = [{ title: "Intro" }, { title: "Results" }];
    const objects = [{ id: "o1", kind: "text", text: "Pump uses 5 V safely" }];
    expect(resolveSlideFinding(f, slides, false, objects)).toEqual({ index: 1, title: "Results", objectId: "o1" });
    expect(resolveSlideFinding(f, slides, true, objects)).toBeNull();
    expect(resolveSlideFinding(f, [{ title: "Results" }, { title: "Intro" }], false, objects)).toBeNull();
    expect(resolveSlideFinding(f, slides, false, [...objects, { ...objects[0]!, id: "o2" }])?.objectId).toBeUndefined();
    expect(resolveSlideFinding(finding({ ...f, slideNumber: 3 }), slides, false)).toBeNull();
  });
});
