import { defineConfig } from 'vitest/config'
import path from 'node:path'

export default defineConfig({
  root: path.resolve(import.meta.dirname, '../..'),
  resolve: { alias: {
    '@': path.resolve(import.meta.dirname, '../../frontend/student/src'),
    'lucide-react': path.resolve(import.meta.dirname, 'task44-web-tests/icons-stub.ts'),
    'react-router-dom': path.resolve(import.meta.dirname, 'task44-web-tests/router-stub.ts'),
    react: path.resolve(import.meta.dirname, '../../frontend/workshop/node_modules/react'),
    'react-dom': path.resolve(import.meta.dirname, '../../frontend/workshop/node_modules/react-dom'),
  } },
  test: {
    include: ['tools/frontend-quality/task44-web-tests/**/*.test.tsx', 'frontend/workshop/tests/**/*.test.ts'],
    coverage: {
      provider: 'v8', reporter: ['text', 'json-summary', 'lcov'],
      thresholds: { statements: 90, branches: 90, functions: 90, lines: 90 },
      reportsDirectory: process.env.TASK44_COVERAGE_DIR ?? 'tools/frontend-quality/coverage/task44-web',
      include: [
        'frontend/workshop/src/api/workshopTables.ts',
        'frontend/workshop/src/components/LiveTableDetails.tsx',
        'frontend/workshop/src/components/LiveWorkshopFloor.tsx',
        'frontend/workshop/src/components/WorkshopPlanningSandbox.tsx',
        'frontend/workshop/src/components/BaselinePlanningTrial.tsx',
        'frontend/workshop/src/components/MetricPlanningTrial.tsx',
        'frontend/workshop/src/components/MetricFurnitureFloor.tsx',
        'frontend/workshop/src/components/TableFurniture.tsx',
        'frontend/workshop/src/components/tableSeating.ts',
        'frontend/workshop/src/pages/LiveWorkshopMapPage.tsx',
        'frontend/student/src/components/StudentWorkshopMap.tsx',
        'frontend/student/src/lib/notifications.tsx',
        'frontend/supervisor/src/components/supervisor/SupervisorTopBar.tsx',
        'shared/web/WorkshopMapViewer.tsx',
      ],
    },
  },
})
