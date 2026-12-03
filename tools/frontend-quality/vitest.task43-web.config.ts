import { defineConfig } from 'vitest/config'
import path from 'node:path'

export default defineConfig({
  root: path.resolve(import.meta.dirname, '../..'),
  resolve: { alias: {
    'lucide-react': path.resolve(import.meta.dirname, 'task43-web-tests/icons.ts'),
    react: path.resolve(import.meta.dirname, 'node_modules/react'),
    'react-dom': path.resolve(import.meta.dirname, 'node_modules/react-dom'),
  } },
  test: {
    environment: 'jsdom',
    include: ['tools/frontend-quality/task43-web-tests/**/*.test.tsx'],
    coverage: {
      provider: 'v8', reporter: ['text', 'json-summary'],
      thresholds: { statements: 90, branches: 90, functions: 90, lines: 90 },
      reportsDirectory: 'tools/frontend-quality/coverage/task43-web',
      include: ['frontend/workshop/src/components/AnnouncementAction.tsx'],
    },
  },
})
