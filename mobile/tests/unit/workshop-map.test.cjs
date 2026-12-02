const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
function load(file) {
  const module = { exports: {} };
  const source = fs.readFileSync(path.join(__dirname, "../../src/features", file), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  vm.runInThisContext(`(function(module,exports){${js}})`)(module, module.exports);
  return module.exports;
}
test("redacted supervisor assignments stay hidden and own tables are highlighted", () => {
  const model = load("workshop/tableModel.ts");
  const data = [{ projectId: "own", highlighted: true }, { projectId: null, highlighted: false }];
  assert.deepEqual(model.visibleAssignments(data), [data[0]]);
  assert.equal(model.tableHighlighted(data), true);
  assert.equal(model.tableHighlighted([{ projectId: null, highlighted: false }]), false);
});
test("student table notices open the current map regardless of read status", () => {
  const { notificationMapTarget } = load("shared/notificationModel.ts");
  assert.equal(notificationMapTarget("table", "STUDENT"), "/native/student/map");
  assert.equal(notificationMapTarget("table", "SUPERVISOR"), null);
  assert.equal(notificationMapTarget("attendance", "STUDENT"), null);
});
