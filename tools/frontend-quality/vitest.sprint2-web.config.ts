import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";
const root = path.resolve(import.meta.dirname, "../..");
export default defineConfig({
  root,
  tsconfig: path.resolve(import.meta.dirname, "tsconfig.json"),
  plugins: [react()],
  resolve: {
    alias: {
      "@tanstack/react-router": path.join(root, "frontend/student/node_modules/@tanstack/react-router"),
      "@testing-library/react": path.resolve(
        import.meta.dirname,
        "node_modules/@testing-library/react",
      ),
      "@": path.join(root, "frontend/student/src"),
      react: path.resolve(import.meta.dirname, "node_modules/react"),
      "react-dom": path.resolve(import.meta.dirname, "node_modules/react-dom"),
    },
  },
  test: {
    server: { deps: { inline: [/@radix-ui/] } },
    environment: "jsdom",
    globals: true,
    setupFiles: ["frontend/student/src/test/setup.ts"],
    maxWorkers: 1,
    include: [
      "frontend/student/src/test/project-finance.test.tsx",
      "frontend/student/src/test/purchase-assistant*.test.tsx",
      "frontend/student/src/test/analysis-persistence.test.tsx",
      "frontend/student/src/test/global-price-guard.test.ts",
      "tools/frontend-quality/sprint2-tests/**/*.test.tsx",
      "tools/frontend-quality/sprint3-tests/task-weeks.test.tsx",
      "tools/frontend-quality/sprint2-native-tests/semesters.test.tsx",
      "tools/frontend-quality/sprint2-native-tests/percent.test.tsx",
      "tools/frontend-quality/sprint2-native-tests/task-dates.test.tsx",
    ],
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary", "json", "lcov"],
      reportsDirectory: "tools/frontend-quality/coverage/sprint2-web",
      include: [
        "shared/project-work/**/*.{ts,tsx}",
        "frontend/student/src/lib/projectWorkspace.tsx",
        "frontend/student/src/components/ProjectFinance.tsx",
        "frontend/student/src/components/PurchaseAssistant.tsx",
        "frontend/student/src/components/ProjectTeamTasks.tsx",
        "frontend/department/src/components/DepartmentGroups.tsx",
        "frontend/department/src/components/DepartmentGroupCard.tsx",
      ],
      exclude: ["**/*.d.ts"],
      thresholds: { lines: 90, branches: 90, functions: 90, statements: 90 },
    },
  },
});
