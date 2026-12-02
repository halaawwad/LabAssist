const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  path = require("node:path");
const { normalizeLcov } = require("../prepare-sprint2-sonar.cjs");
const root = path.resolve(__dirname, "../../..");
test("Task 4.4 Sonar coverage reports and sources are declared", () => {
  const fs = require("node:fs");
  const config = fs.readFileSync(path.join(root, "tools/frontend-quality/sonar-project.properties"), "utf8");
  for (const value of ["coverage/task44-web/lcov-sonar.info", "coverage/task44-native/lcov-sonar.info", "shared/web/WorkshopMapViewer.tsx", "mobile/src/features/workshop"]) assert.ok(config.includes(value), value);
});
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
const fs = require("node:fs"),
  os = require("node:os");
const { prepareSnapshot } = require("../prepare-sprint2-sonar.cjs");
test("snapshot includes only explicit code and reports, excludes unrelated files and never reuses a dirty destination", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "labassist-sonar-"));
  try {
    for (const file of [
      "owned/module.ts",
      "tests/owned.test.ts",
      "unrelated/private.env",
      "owned/image.png",
    ]) {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), "sample");
    }
    const config = "sonar.sources=owned\nsonar.tests=tests\n";
    fs.mkdirSync(path.join(root, "tools/frontend-quality"), { recursive: true });
    fs.writeFileSync(path.join(root, "tools/frontend-quality/sonar.sprint2.properties"), config);
    for (const dir of [
      "backend/api/coverage/sprint2",
      "tools/frontend-quality/coverage/sprint2-web",
      "tools/frontend-quality/coverage/sprint2-native",
    ]) {
      fs.mkdirSync(path.join(root, dir), { recursive: true });
      fs.writeFileSync(path.join(root, dir, "lcov-sonar.info"), "SF:owned/module.ts\n");
    }
    const manifest = prepareSnapshot(root, ".local/scoped");
    assert.deepEqual(
      manifest.map((x) => x.file),
      ["owned/module.ts", "tests/owned.test.ts"],
    );
    assert.equal(fs.existsSync(path.join(root, ".local/scoped/unrelated")), false);
    assert.equal(fs.existsSync(path.join(root, ".local/scoped/owned/image.png")), false);
    assert.throws(() => prepareSnapshot(root, ".local/scoped"), /already exists/);
    assert.throws(() => prepareSnapshot(root, "published"), /ignored .local/);
  } finally {
    assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir()) + path.sep));
    fs.rmSync(root, { recursive: true });
  }
});
