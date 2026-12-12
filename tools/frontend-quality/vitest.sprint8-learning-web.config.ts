import { defineConfig } from "vitest/config";
import path from "node:path";
import base from "./vitest.sprint2-web.config.ts";

/** Sprint 8 Learning Hub acceptance feedback: weekly accordion, lesson screen, diagrams and readable sources (web + shared). */
export default defineConfig({
  ...base,
  resolve: {
    ...base.resolve,
    alias: {
      ...(base.resolve?.alias as Record<string, string>),
      "@tanstack/react-router": path.resolve(import.meta.dirname, "sprint8-learning-tests/boundaries/react-router.tsx"),
    },
  },
  test: {
    ...base.test,
    include: ["tools/frontend-quality/sprint8-learning-tests/**/*.test.tsx"],
    coverage: {
      ...base.test?.coverage,
      include: [
        "shared/learning-hub/diagram-layout.ts",
        "shared/learning-hub/lesson-view.ts",
        "frontend/student/src/components/TaskLearning.tsx",
        "frontend/student/src/components/LessonDiagram.tsx",
        "frontend/student/src/components/LearningSources.tsx",
      ],
      reportsDirectory: "tools/frontend-quality/coverage/sprint8-learning-web",
      thresholds: {},
    },
  },
});
