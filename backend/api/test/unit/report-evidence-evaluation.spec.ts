import { evaluateRetrieval } from "../../tools/evaluate-report-evidence";
it("retrieves the independently specified source page for every curated benchmark case", () => {
  const result = evaluateRetrieval();
  expect(result.cases).toBe(8);
  expect(result.recallAt2).toBe(1);
  expect(result.results.every((r) => r.hit)).toBe(true);
});
