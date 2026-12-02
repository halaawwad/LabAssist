const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { Client } = require("pg");
const { apply, hash, assertDataset, publicRow } = require("../../tools/shared-data.cjs");
const dir = path.resolve(__dirname, "../../shared-data");
const names = fs
  .readdirSync(dir)
  .filter((n) => /^\d{14}_project_workspace\.json$/.test(n))
  .sort();
const latest = JSON.parse(fs.readFileSync(path.join(dir, names.at(-1)), "utf8"));
test("every published workspace snapshot has stable identities and excludes credentials and private files", () => {
  for (const name of names) {
    const data = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
    assertDataset(data);
    const raw = JSON.stringify(data);
    for (const key of [
      "password_hash",
      "token_hash",
      "refresh_token",
      "activation_token",
      "smtp_password",
    ])
      assert.ok(!raw.includes('"' + key + '"'));
    assert.ok(
      data.tables
        .find((t) => t.name === "accounts")
        .rows.every((r) => ["PENDING_ACTIVATION", "DISABLED"].includes(r.status)),
    );
  }
});
test("rejects corrupt, duplicate, private and unsupported snapshots before writing", () => {
  const change = (fn) => {
    const d = structuredClone(latest);
    fn(d);
    d.digest = hash(d.tables);
    return d;
  };
  assert.throws(() => assertDataset({ ...latest, digest: "wrong" }), /integrity/);
  assert.throws(() => assertDataset(change((d) => d.tables.push(d.tables[0]))), /structure/);
  assert.throws(
    () => assertDataset(change((d) => d.tables[0].rows.push(d.tables[0].rows[0]))),
    /Duplicate/,
  );
  assert.throws(
    () =>
      assertDataset(
        change((d) => {
          d.tables[0].rows[0][d.tables[0].pk[0]] = null;
        }),
      ),
    /primary key/,
  );
  assert.throws(
    () =>
      assertDataset(
        change((d) => {
          d.tables.find((t) => t.name === "accounts").rows[0].password_hash = "never-export";
        }),
      ),
    /Private/,
  );
  assert.throws(
    () =>
      assertDataset(
        change((d) => {
          d.tables[0].name = "auth_sessions";
        }),
      ),
    /structure/,
  );
  assert.equal(
    publicRow("accounts", { id: "a", status: "ACTIVE", password_hash: "secret" }).status,
    "PENDING_ACTIVATION",
  );
  assert.equal(publicRow("projects", { cover_file_id: "private" }).cover_file_id, null);
});
test(
  "replay is idempotent; conflicting collaborator edits and triggers survive rollback",
  { skip: !process.env.SHARED_TEST_DATABASE_URL },
  async () => {
    const url = new URL(process.env.SHARED_TEST_DATABASE_URL);
    assert.ok(
      ["127.0.0.1", "localhost"].includes(url.hostname) &&
        /^\/labassist_.*_test$/.test(url.pathname),
      "Use an isolated local _test database",
    );
    const db = new Client({ connectionString: url.toString() });
    await db.connect();
    const project = latest.tables.find((t) => t.name === "projects").rows[0];
    let previous;
    try {
      const first = await apply(db, latest, true);
      const again = await apply(db, latest, true);
      assert.equal(first.inserted, 0);
      assert.equal(again.inserted, 0);
      assert.equal(again.updated, 0);
      previous = (
        await db.query("SELECT name FROM labassist_student.projects WHERE id=$1", [project.id])
      ).rows[0].name;
      await db.query("UPDATE labassist_student.projects SET name=$2 WHERE id=$1", [
        project.id,
        "Local collaborator change",
      ]);
      const changed = structuredClone(latest);
      changed.tables.find((t) => t.name === "projects").rows[0].name = "Incoming different change";
      changed.digest = hash(changed.tables);
      await assert.rejects(() => apply(db, changed, true), /Shared data conflict/);
      assert.equal(
        (await db.query("SELECT name FROM labassist_student.projects WHERE id=$1", [project.id]))
          .rows[0].name,
        "Local collaborator change",
      );
      assert.equal(
        (
          await db.query(
            "SELECT count(*)::int n FROM pg_trigger WHERE tgrelid='labassist_student.projects'::regclass AND NOT tgisinternal AND tgenabled='D'",
          )
        ).rows[0].n,
        0,
      );
    } finally {
      if (previous !== undefined)
        await db.query("UPDATE labassist_student.projects SET name=$2 WHERE id=$1", [
          project.id,
          previous,
        ]);
      await db.end();
    }
  },
);

test("shared update checksums survive Windows/Linux checkout without allowing content edits", () => {
  const { updateChecksums } = require("../../tools/shared-data-updates.cjs");
  const lf = updateChecksums([Buffer.from("exports.apply=run;\n"), Buffer.from('{"version":1}\n')]);
  const windows = updateChecksums([
    Buffer.from("exports.apply=run;\r\n"),
    Buffer.from('{"version":1}\r\n'),
  ]);
  assert.equal(lf.checksum, windows.checksum);
  assert.ok(windows.accepted.has(lf.checksum));
  const edited = updateChecksums([
    Buffer.from("exports.apply=changed;\n"),
    Buffer.from('{"version":1}\n'),
  ]);
  assert.ok(!edited.accepted.has(lf.checksum));
});
