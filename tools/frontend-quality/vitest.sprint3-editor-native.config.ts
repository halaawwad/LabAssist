import { defineConfig } from "vitest/config";
import base from "./vitest.sprint2-native.config";
import path from "node:path";
export default defineConfig({
  ...base,
  resolve: {
    ...base.resolve,
    alias: {
      ...base.resolve?.alias,
      ...Object.fromEntries(
        [
          "expo-image-picker",
          "expo-document-picker",
          "expo-sharing",
          "react-native-safe-area-context",
          "lucide-react-native",
          "react-native-svg",
          "expo-router",
          "expo-file-system",
          "expo-audio",
        ].map((name) => [
          name,
          path.resolve(import.meta.dirname, "sprint3-editor-native-tests/boundaries", name + ".ts"),
        ]),
      ),
      "@report-native-primitives": path.resolve(import.meta.dirname, "tests/native-primitives.tsx"),
    },
  },
  plugins: [
    ...(base.plugins ?? []),
    {
      name: "native-editor-test-boundaries",
      // Device APIs are supplied by each test. Resolve the same boundary on CI,
      // where root node_modules contains only the student web dependencies.
      resolveId(id) {
        if (
          [
            "expo-image-picker",
            "expo-document-picker",
            "expo-sharing",
            "react-native-safe-area-context",
            "lucide-react-native",
            "react-native-svg",
            "expo-router",
          ].includes(id)
        )
          return "\0native-editor-test:" + id;
      },
      load(id) {
        if (id.startsWith("\0native-editor-test:")) return "export {};";
      },
      transform(code, id) {
        if (id.replace(/\\/g, "/").includes("mobile/src/"))
          return code
            .replace(/require\(["'][^"']+\.(?:png|jpg)["']\)/g, "1")
            .replace(/from (["'])react-native\1/g, 'from "@report-native-primitives"');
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
