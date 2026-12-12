import { defineConfig } from "vitest/config";
import base from "./vitest.sprint2-web.config";
export default defineConfig({
  ...base,
  resolve: { ...base.resolve, alias: { ...base.resolve?.alias, "pdf-buffer": "buffer" } },
  test: {
    ...base.test,
    include: [
      "tools/frontend-quality/sprint3-editor-web-tests/**/*.test.tsx",
      "tools/frontend-quality/sprint3-tests/report-history-dialog.test.tsx",
      "tools/frontend-quality/sprint3-tests/saved-drafts-controls.test.tsx",
    ],
    coverage: {
      ...base.test?.coverage,
      include: [
        "frontend/student/src/components/FinalReportEditor.tsx",
        "frontend/student/src/components/WeeklyReportEditor.tsx",
        "frontend/student/src/components/WeeklyReportPaper.tsx",
        "frontend/student/src/components/WeeklyReportReadiness.tsx",
        "frontend/student/src/components/PresentationEditor.tsx",
        "frontend/student/src/components/PresentationCanvas.tsx",
        "frontend/student/src/components/PresentationObjectTools.tsx",
        "frontend/student/src/components/SavedProjectDrafts.tsx",
        "frontend/student/src/components/ReportHistoryDialog.tsx",
      ],
      reportsDirectory: "tools/frontend-quality/coverage/sprint3-editor-web",
      thresholds: { lines: 90, branches: 90, functions: 90, statements: 90 },
    },
  },
});
