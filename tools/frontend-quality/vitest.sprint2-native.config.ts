import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";
const root = path.resolve(import.meta.dirname, "../..");
export default defineConfig({
  root,
  tsconfig: path.resolve(import.meta.dirname, "tsconfig.json"),
  plugins: [
    react(),
    {
      name: "native-audio-test-boundaries",
      resolveId(id) {
        if (["expo-audio", "expo-file-system"].includes(id)) return "\0sprint2-test:" + id;
      },
      load(id) {
        if (id.startsWith("\0sprint2-test:")) return "export {};";
      },
    },
  ],
  resolve: {
    alias: {
      "expo-audio": path.resolve(import.meta.dirname, "task45-native-tests/audio.ts"),
      "expo-file-system": path.resolve(import.meta.dirname, "task45-native-tests/device-modules.tsx"),
      "lucide-react-native": path.resolve(import.meta.dirname, "task45-native-tests/icons.tsx"),
      "react-native-svg": path.resolve(import.meta.dirname, "task45-native-tests/svg.ts"),
      "expo-router": path.resolve(import.meta.dirname, "task45-native-tests/expo-router.ts"),
      "@testing-library/react": path.resolve(
        import.meta.dirname,
        "node_modules/@testing-library/react",
      ),
      "react-native": path.resolve(import.meta.dirname, "tests/native-primitives.tsx"),
      "@": path.resolve(root, "mobile/src"),
      react: path.resolve(import.meta.dirname, "node_modules/react"),
      "react-dom": path.resolve(import.meta.dirname, "node_modules/react-dom"),
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["frontend/student/src/test/setup.ts"],
    include: ["tools/frontend-quality/sprint2-native-tests/**/*.test.tsx"],
    maxWorkers: 1,
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary", "json", "lcov"],
      reportsDirectory: "tools/frontend-quality/coverage/sprint2-native",
      include: [
        "mobile/src/features/department/DepartmentGroupForm.tsx",
        "mobile/src/native/ProjectWorkForms.tsx",
        "mobile/src/native/ProjectFinance.tsx",
        "mobile/src/native/StudentReference.tsx",
        "mobile/src/native/ProjectDetails.tsx",
        "mobile/src/native/PurchaseAssistant.tsx",
      ],
      thresholds: { lines: 90, branches: 90, functions: 90, statements: 90 },
    },
  },
});
