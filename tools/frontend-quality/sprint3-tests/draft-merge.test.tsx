import { describe, it, expect } from "vitest";
import { mergeReportDraft, conflictText } from "../../../shared/reports/draft-merge";
const base = {
  meta: { title: "CropBot", supervisor: "Ashraf" },
  sections: [
    { id: "intro", blocks: [{ id: "a", text: "Initial introduction" }] },
    { id: "results", blocks: [{ id: "b", text: "Initial results" }] },
  ],
};
const copy = () => structuredClone(base);
describe("three-way report edits", () => {
  it("keeps both authors' edits in different sections and leaves inputs untouched", () => {
    const mine = copy(),
      theirs = copy();
    mine.sections[0].blocks[0].text = "Noor introduction";
    theirs.sections[1].blocks[0].text = "Hala results";
    const merged = mergeReportDraft(base, mine, theirs);
    expect(merged.conflicts).toEqual([]);
    expect(merged.content.sections.map((s) => s.blocks[0].text)).toEqual([
      "Noor introduction",
      "Hala results",
    ]);
    expect(base.sections[0].blocks[0].text).toBe("Initial introduction");
  });
  it("merges different metadata fields", () => {
    const mine = copy(),
      theirs = copy();
    mine.meta.title = "New title";
    theirs.meta.supervisor = "New supervisor";
    expect(mergeReportDraft(base, mine, theirs).content.meta).toEqual({
      title: "New title",
      supervisor: "New supervisor",
    });
  });
  it("shows both versions for the same paragraph and requires a valid choice", () => {
    const mine = copy(),
      theirs = copy();
    mine.sections[0].blocks[0].text = "Noor";
    theirs.sections[0].blocks[0].text = "Hala";
    const c = mergeReportDraft(base, mine, theirs);
    expect(c.conflicts).toHaveLength(1);
    expect(c.conflicts[0]).toMatchObject({ mine: "Noor", theirs: "Hala" });
    for (const choice of ["mine", "theirs"] as const) {
      const result = mergeReportDraft(base, mine, theirs, { [c.conflicts[0].id]: choice });
      expect(result.conflicts).toEqual([]);
      expect(result.content.sections[0].blocks[0].text).toBe(choice === "mine" ? "Noor" : "Hala");
    }
  });
  it("accepts identical edits and an unchanged author", () => {
    expect(mergeReportDraft(base, base, copy()).conflicts).toEqual([]);
    const changed = copy();
    changed.meta.title = "Both";
    expect(mergeReportDraft(base, changed, structuredClone(changed)).content).toEqual(changed);
    expect(mergeReportDraft(base, base, changed).content).toEqual(changed);
  });
  it("does not silently combine conflicting insertion, removal or reordering", () => {
    const mine = copy(),
      theirs = copy();
    mine.sections.reverse();
    theirs.sections[0].blocks[0].text = "Changed before deletion";
    expect(mergeReportDraft(base, mine, theirs).conflicts).toHaveLength(1);
    mine.sections = [];
    expect(mergeReportDraft(base, mine, theirs).conflicts).toHaveLength(1);
  });
  it("merges additions and deletions to separate object fields", () => {
    expect(mergeReportDraft<any>({ a: 1, b: 2 }, { a: 1, c: 3 }, { a: 5, b: 2 }).content).toEqual({
      a: 5,
      c: 3,
    });
    expect(mergeReportDraft<any>(undefined, { a: 1 }, { b: 2 }).content).toEqual({ a: 1, b: 2 });
  });
  it("requires a choice when one author deletes what the other edits", () => {
    const c = mergeReportDraft<any>({ a: 1 }, {}, { a: 2 });
    expect(c.conflicts[0].mine).toBeUndefined();
    expect(
      mergeReportDraft<any>({ a: 1 }, {}, { a: 2 }, { [c.conflicts[0].id]: "theirs" }).content,
    ).toEqual({ a: 2 });
  });
  it("treats unkeyed arrays, duplicate IDs and root primitives as competing units", () => {
    for (const [old, a, b] of [
      [[1], [2], [3]],
      [
        [{ id: "x" }, { id: "x" }],
        [{ id: "x", v: 1 }, { id: "x" }],
        [{ id: "x" }, { id: "x", v: 2 }],
      ],
      [[{ x: 0 }], [{ x: 1 }], [{ x: 2 }]],
      [null, 1, 2],
    ] as any[]) {
      expect(mergeReportDraft(old, a, b).conflicts).toHaveLength(1);
    }
    expect(mergeReportDraft("base", "mine", "theirs").conflicts[0].path).toBe("Report");
  });
  it("does not expose private media bytes in review text", () => {
    expect(conflictText(undefined)).toContain("Deleted");
    expect(conflictText("hello")).toBe("hello");
    expect(conflictText("data:image/png;base64,secret")).toContain("Media");
    expect(conflictText("labassist-report-asset:v1:private")).not.toContain("private");
    expect(conflictText({ url: "data:image/png;base64,secret", text: "keep" })).not.toContain(
      "secret",
    );
    expect(conflictText({ text: "keep" })).toContain("keep");
  });
});
