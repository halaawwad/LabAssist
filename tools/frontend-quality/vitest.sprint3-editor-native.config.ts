import { defineConfig } from "vitest/config";
import base from "./vitest.sprint2-native.config";
export default defineConfig({
  ...base,
  plugins: [
    ...(base.plugins ?? []),
    {
      name: "native-editor-test-images",
      transform(code, id) {
        if (id.replace(/\\/g, "/").includes("mobile/src/"))
          return code.replace(/require\(["'][^"']+\.(?:png|jpg)["']\)/g, "1");
        return null;
      },
    },
  ],
  test: {
    ...base.test,
    include: ["tools/frontend-quality/sprint3-editor-native-tests/**/*.test.tsx"],
    coverage: {
      ...base.test?.coverage,
      include: [
        "mobile/src/native/reports/SlideReorderStrip.tsx",
        "mobile/src/native/reports/SavedProjectDrafts.tsx",
        "mobile/src/native/reports/FinalReportEditor.tsx",
        "mobile/src/native/reports/WeeklyReportEditor.tsx",
        "mobile/src/native/reports/PresentationEditor.tsx",
        "mobile/src/native/reports/ReportHistory.tsx",
      ],
      reportsDirectory: "tools/frontend-quality/coverage/sprint3-editor-native",
      thresholds: { lines: 90, branches: 90, functions: 90, statements: 90 },
    },
  },
});
