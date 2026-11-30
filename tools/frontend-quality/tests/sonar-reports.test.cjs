const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  path = require("node:path");
const { normalizeLcov } = require("../prepare-sprint2-sonar.cjs");
const root = path.resolve(__dirname, "../../..");
test("API report resolves from backend API while web/native reports resolve from the repository", () => {
  assert.equal(
    normalizeLcov("SF:src/project-work/service.ts\nDA:1,1\n", root, "backend/api"),
    "SF:backend/api/src/project-work/service.ts\nDA:1,1\n",
  );
  assert.equal(
    normalizeLcov("SF:mobile/src/native/ProjectDetails.tsx\n", root),
    "SF:mobile/src/native/ProjectDetails.tsx\n",
  );
  assert.equal(
    normalizeLcov("SF:frontend\\student\\src\\lib\\projectWorkspace.tsx\n", root),
    "SF:frontend/student/src/lib/projectWorkspace.tsx\n",
  );
});
test("absolute reports are normalized without allowing sources outside the repository", () => {
  assert.equal(
    normalizeLcov("SF:" + path.join(root, "shared/project-work/useLiveProject.ts") + "\n", root),
    "SF:shared/project-work/useLiveProject.ts\n",
  );
  assert.throws(() => normalizeLcov("SF:../../outside.ts\n", root), /escapes repository/);
});
