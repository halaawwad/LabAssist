import fs from "node:fs";
import assert from "node:assert/strict";
import { sprint1Groups } from "./sprint1-scope.mjs";
const report = JSON.parse(
  fs.readFileSync(new URL("./coverage/sprint1/coverage-summary.json", import.meta.url), "utf8"),
);
const entries = Object.entries(report)
  .filter(([file]) => file !== "total")
  .map(([file, metrics]) => [file.replaceAll("\\", "/"), metrics]);
for (const [group, files] of Object.entries(sprint1Groups)) {
  const sources = files.map((file) => {
    const row = entries.find(([name]) => name.endsWith("/" + file));
    assert.ok(row, `Missing coverage source: ${file}`);
    return row[1];
  });
  for (const metric of ["lines", "branches", "functions", "statements"]) {
    const total = sources.reduce((n, row) => n + row[metric].total, 0),
      covered = sources.reduce((n, row) => n + row[metric].covered, 0);
    const percent = total ? (100 * covered) / total : 100;
    console.log(`Sprint 1 ${group} ${metric}: ${percent.toFixed(2)}%`);
    assert.ok(percent >= 90, `Sprint 1 ${group} ${metric} below 90%`);
  }
}
