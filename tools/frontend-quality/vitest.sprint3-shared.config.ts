import { defineConfig } from "vitest/config";
import base from "./vitest.sprint2-web.config";
export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: [
      "tools/frontend-quality/sprint3-tests/**/*.test.tsx",
      "tools/frontend-quality/sprint2-tests/connected-data.test.tsx",
    ],
    coverage: {
      ...base.test?.coverage,
      include: ["shared/reports/**/*.{ts,tsx}"],
      reportsDirectory: "tools/frontend-quality/coverage/sprint3-shared",
      thresholds: { lines: 90, branches: 90, functions: 90, statements: 90 },
    },
  },
});
