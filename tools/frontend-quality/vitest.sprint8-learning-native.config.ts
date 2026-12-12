import { defineConfig } from "vitest/config";
import base from "./vitest.sprint2-native.config.ts";

/** Sprint 8 Learning Hub acceptance feedback: mobile parity for the weekly accordion, lesson screen and diagrams. */
export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: ["tools/frontend-quality/sprint8-learning-native-tests/**/*.test.tsx"],
    coverage: {
      ...base.test?.coverage,
      include: [
        "mobile/src/features/student/TaskLearningPanel.tsx",
        "mobile/src/features/student/LessonDiagramNative.tsx",
        "mobile/src/features/student/LearningPlanPanel.tsx",
      ],
      reportsDirectory: "tools/frontend-quality/coverage/sprint8-learning-native",
      thresholds: {},
    },
  },
});
