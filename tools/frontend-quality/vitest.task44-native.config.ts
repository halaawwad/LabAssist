import { defineConfig } from 'vitest/config'
import path from 'node:path'

export default defineConfig({
  root: path.resolve(import.meta.dirname, '../..'),
  resolve: { alias: {
    '@': path.resolve(import.meta.dirname, '../../mobile/src'),
    'react-native': path.resolve(import.meta.dirname, 'tests/native-primitives.tsx'),
    'expo-router': path.resolve(import.meta.dirname, 'task44-native-tests/router-stub.ts'),
    'lucide-react-native': path.resolve(import.meta.dirname, 'task44-native-tests/icons-stub.ts'),
    'react-native-svg': path.resolve(import.meta.dirname, 'task44-native-tests/svg-stub.ts'),
    react: path.resolve(import.meta.dirname, 'node_modules/react'),
    'react-dom': path.resolve(import.meta.dirname, 'node_modules/react-dom'),
  } },
  test: {
    environment: 'jsdom',
    include: ['tools/frontend-quality/task44-native-tests/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      thresholds: { statements: 90, branches: 90, functions: 90, lines: 90 },
      reporter: ['text', 'json-summary', 'lcov'],
      reportsDirectory: process.env.TASK44_COVERAGE_DIR ?? 'tools/frontend-quality/coverage/task44-native',
      include: [
        'mobile/src/features/workshop/LiveWorkshopMap.tsx',
        'mobile/src/features/workshop/tableModel.ts',
        'mobile/src/features/shared/NotificationCenter.tsx',
        'mobile/src/features/shared/notificationModel.ts',
      ],
    },
  },
})
