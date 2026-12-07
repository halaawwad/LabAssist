import { expect, it } from "vitest";
import { COVER, coverYear, engineeringDepartment } from "../../../shared/reports/cover-layout";
import {
  projectMark,
  projectMarkPaths,
  projectMarkSvg,
  projectMarkUrl,
} from "../../../shared/reports/project-mark";
it("keeps reference A4 proportions and cover text hierarchy", () => {
  expect(COVER.width / COVER.height).toBeCloseTo(210 / 297, 4);
  expect(COVER.titleSize).toBeCloseTo(24.8);
  expect(COVER.bodySize).toBe(12);
  expect(COVER.markTop + COVER.markSize).toBeLessThan(COVER.peopleTop);
  expect(COVER.supervisorTop).toBeGreaterThan(COVER.peopleTop);
  expect(coverYear("2026-12-04")).toBe("2026");
  expect(coverYear("")).toBe("");
  expect(engineeringDepartment("Computer Engineering")).toBe("Computer Engineering Department");
  expect(engineeringDepartment("Computer")).toBe("Computer Engineering Department");
  expect(engineeringDepartment("")).toBe("");
});
it("derives a safe small symbol from the project subject and handles every family", () => {
  expect(projectMark("CropBot", "")).toBeUndefined();
  for (const [title, abstract, kind] of [
    ["CropBot", "Agricultural robot", "agriculture"],
    ["MedBox", "Health monitoring", "health"],
    ["ShopMate", "Shopping cart", "shopping"],
    ["Robot", "Robot navigation", "robotics"],
    ["Circuit", "Embedded electronics", "electronics"],
  ]) {
    const mark = projectMark(title, abstract)!;
    expect(mark.kind).toBe(kind);
    expect(projectMarkPaths(mark).length).toBeGreaterThan(0);
    expect(projectMarkSvg(mark)).toContain("<path");
    expect(projectMarkUrl(mark)).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
    expect(projectMarkSvg(mark)).not.toContain(title);
  }
});
