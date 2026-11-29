import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";
export default defineConfig({
  root: path.resolve(import.meta.dirname, "../.."),
  tsconfig: path.resolve(import.meta.dirname, "tsconfig.json"),
  plugins: [
    react(),
    {
      name: "native-boundary-test-modules",
      // These OS/Expo boundaries are mocked by tests; no mobile SDK install is needed in web CI.
      resolveId(id) {
        return [
          "expo-router",
          "expo-constants",
          "expo-secure-store",
          "react-native-safe-area-context",
          "@react-native-async-storage/async-storage",
          "react-native-svg",
          "lucide-react-native",
        ].includes(id)
          ? "\0native-test:" + id
          : undefined;
      },
      load(id) {
        if (id.startsWith("\0native-test:")) return "export {};";
      },
    },
  ],
  resolve: {
    alias: {
      "react-native": path.resolve(import.meta.dirname, "tests/native-primitives.tsx"),
      "@": path.resolve(import.meta.dirname, "../../mobile/src"),
      react: path.resolve(import.meta.dirname, "node_modules/react"),
      "react-dom": path.resolve(import.meta.dirname, "node_modules/react-dom"),
    },
  },
  test: {
    environment: "jsdom",
    include: ["tools/frontend-quality/tests/**/*.test.tsx"],
    maxWorkers: 1,
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov", "json-summary"],
      reportsDirectory: "tools/frontend-quality/coverage",
      include: [
        "shared/auth/**/*.{ts,tsx}",
        "shared/web/AccessLogin.tsx",
        "frontend/department/src/**/*.{ts,tsx}",
        "mobile/src/features/auth/AccountAccessScreen.tsx",
        "mobile/src/features/auth/client.ts",
        "mobile/src/app/native/login.tsx",
        "mobile/src/state/NativeSession.tsx",
        "mobile/src/features/department/AccountAdministration.tsx",
      ],
      exclude: ["**/*.d.ts"],
    },
  },
});
