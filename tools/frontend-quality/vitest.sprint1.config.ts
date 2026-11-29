import { defineConfig } from "vitest/config";
import base from "./vitest.config.ts";
import { sprint1Groups } from "./sprint1-scope.mjs";
export default defineConfig({
  ...base,
  test: {
    ...base.test,
    coverage: {
      ...base.test?.coverage,
      include: Object.values(sprint1Groups).flat(),
      reportsDirectory: "tools/frontend-quality/coverage/sprint1",
      thresholds: { lines: 90, branches: 90, functions: 90, statements: 90 },
    },
  },
});
