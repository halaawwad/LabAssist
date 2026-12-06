const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

test("notification groups retain distinct corrections, sort newest first and filter read items", () => {
  const source = fs.readFileSync(path.join(__dirname, "../src/features/shared/notificationModel.ts"), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  vm.runInThisContext(`(function(module,exports){${code}\n})`)(module, module.exports);
  const rows = [
    { id: "old", createdAt: "2026-01-01T00:00:00Z", readAt: null },
    { id: "read", createdAt: "2026-01-03T00:00:00Z", readAt: "2026-01-04T00:00:00Z" },
    { id: "correction", createdAt: "2026-01-02T00:00:00Z", readAt: null },
  ];
  const all = module.exports.groupNotifications(rows, "all");
  assert.deepEqual(all.unread.map(x => x.id), ["correction", "old"]);
  assert.deepEqual(all.earlier.map(x => x.id), ["read"]);
  const unread = module.exports.groupNotifications(rows, "unread");
  assert.deepEqual(unread.unread.map(x => x.id), ["correction", "old"]);
  assert.deepEqual(unread.earlier, []);
  assert.deepEqual(rows.map(x => x.id), ["old", "read", "correction"]);
});

test("meeting notifications open the role's Meetings page and table updates keep the student map", () => {
  const source = fs.readFileSync(path.join(__dirname, "../src/features/shared/notificationModel.ts"), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  vm.runInThisContext(`(function(module,exports){${code}\n})`)(module, module.exports);
  const { notificationTarget } = module.exports;
  assert.equal(notificationTarget({ kind: "MEETING_REMINDER", category: null }, "STUDENT"), "/native/student/meetings");
  assert.equal(notificationTarget({ kind: "MEETING_REQUEST", category: null }, "SUPERVISOR"), "/native/supervisor/meetings");
  assert.equal(notificationTarget({ kind: "MEETING_INVITE", category: null }, "WORKSHOP_MANAGER"), null);
  assert.equal(notificationTarget({ kind: "WORKSHOP_UPDATE", category: "table" }, "STUDENT"), "/native/student/map");
  assert.equal(notificationTarget({ kind: "MESSAGE", category: null }, "STUDENT"), null);
});
