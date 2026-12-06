const { test } = require("node:test"),
  assert = require("node:assert/strict");
const update = require("../../shared-data/20261206230000_shopmate_source_advisory.cjs"),
  data = require("../../shared-data/20261206230000_shopmate_source_advisory.json");
async function check(fn) {
  const old = process.env.SHARED_PROJECT_DATA,
    env = process.env.NODE_ENV;
  process.env.SHARED_PROJECT_DATA = "true";
  process.env.NODE_ENV = "test";
  try {
    await fn();
  } finally {
    if (old === undefined) delete process.env.SHARED_PROJECT_DATA;
    else process.env.SHARED_PROJECT_DATA = old;
    if (env === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = env;
  }
}
function db(mode) {
  const calls = [];
  return {
    calls,
    query: async (sql, args) => {
      calls.push({ sql, args });
      if (sql.includes("SELECT v.id"))
        return { rowCount: mode === "wrong-source" ? 0 : 1, rows: [{ id: data.version_id }] };
      if (sql.includes("SELECT status"))
        return mode === "existing"
          ? { rowCount: 1, rows: [{ status: "SUCCEEDED", sha: data.sha256 }] }
          : mode === "conflict"
            ? { rowCount: 1, rows: [{ status: "SUCCEEDED", sha: "different" }] }
            : { rowCount: 0, rows: [] };
      if (sql.includes("SELECT id FROM")) return { rowCount: mode === "newer" ? 1 : 0, rows: [] };
      return { rowCount: 1, rows: [] };
    },
  };
}
test("advisory import follows pending-to-finished guards without disabling triggers or changing report content", () =>
  check(async () => {
    const client = db();
    await update.apply(client);
    const writes = client.calls.filter((c) => /^(INSERT|UPDATE)/.test(c.sql));
    assert.equal(writes.length, 2);
    assert.ok(writes.every((c) => c.sql.includes("report_check_runs")));
    assert.ok(!client.calls.some((c) => /ALTER|DELETE|TRUNCATE/.test(c.sql)));
    const result = JSON.parse(writes[1].args[0]);
    assert.equal(result.sourceSha256, data.sha256);
    assert.equal(result.capturedAt, data.created_at);
    assert.equal(result.advisory, true);
  }));
for (const mode of ["existing", "newer"])
  test("preserves " + mode + " advisory results", () =>
    check(async () => {
      const client = db(mode);
      await update.apply(client);
      assert.ok(!client.calls.some((c) => /^(INSERT|UPDATE)/.test(c.sql)));
    }),
  );
for (const mode of ["wrong-source", "conflict"])
  test("rejects " + mode + " without writes", () =>
    check(async () => {
      const client = db(mode);
      await assert.rejects(update.apply(client));
      assert.ok(!client.calls.some((c) => /^(INSERT|UPDATE)/.test(c.sql)));
    }),
  );
test("requires opt-in development mode", () =>
  check(async () => {
    process.env.NODE_ENV = "production";
    await assert.rejects(update.apply(db()), { code: "SHARED_DATA_PENDING" });
  }));
