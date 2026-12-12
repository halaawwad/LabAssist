import { it, expect } from "vitest";
import { moveSlideTo, slideDropIndex } from "../../../shared/reports/slide-order";
it("moves the tenth slide to fourth without losing objects, original layout or selection identity", () => {
  const slides = Array.from({ length: 10 }, (_, i) => ({
    id: String(i),
    objects: [{ text: "original " + i }],
    importedSource: { path: "slide" + i },
  }));
  const next = moveSlideTo(slides, 9, 3);
  expect(next.map((s) => s.id)).toEqual(["0", "1", "2", "9", "3", "4", "5", "6", "7", "8"]);
  expect(next[3]).toBe(slides[9]);
  expect(slides[9].id).toBe("9");
  expect(new Set(next.map((s) => s.id)).size).toBe(10);
  expect(moveSlideTo(next, 3, 9)).toEqual(slides);
});
it.each([
  [-1, 0],
  [0, -1],
  [10, 0],
  [0, 10],
  [1.5, 0],
  [0, 1.2],
  [NaN, 0],
  [0, NaN],
  [3, 3],
])("ignores invalid or unchanged move %s → %s", (from, to) => {
  const slides = [1, 2, 3, 4];
  expect(moveSlideTo(slides, from, to)).toBe(slides);
});
it("calculates horizontal drop positions with scrolling and clamps either end", () => {
  expect(slideDropIndex(0, 10, 0, 10)).toBe(0);
  expect(slideDropIndex(5000, 10, 0, 10)).toBe(9);
  expect(slideDropIndex(100, 10, 495, 10)).toBe(3);
  expect(slideDropIndex(200, 0, 0, 10, 100)).toBe(2);
});
