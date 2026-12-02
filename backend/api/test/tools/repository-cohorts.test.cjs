const fs = require("fs"),
  test = require("node:test"),
  assert = require("node:assert/strict");
const { validate } = require("../../tools/repository-cohorts.cjs");
const data = require("../../shared-data/20261202171300_repository_cohorts.json");
test("cohort seed is exactly CropBot + 24 intact current groups + 15 intact previous groups", () => {
  validate(data);
  const { manifest, workspace } = data,
    table = (n) => workspace.tables.find((t) => t.name === n).rows,
    accounts = new Map(table("accounts").map((a) => [a.id, a]));
  assert.equal(manifest.projects.filter((p) => p.cohort === "current").length, 24);
  assert.equal(manifest.projects.filter((p) => p.cohort === "previous").length, 15);
  for (const project of manifest.projects) {
    const names = table("project_students")
      .filter((m) => m.project_id === project.id)
      .map((m) => accounts.get(m.student_id).full_name)
      .sort();
    assert.deepEqual(names, [...project.authors].sort());
    const supervisors = table("project_supervisors")
      .filter((s) => s.project_id === project.id)
      .map((s) => accounts.get(s.supervisor_id).full_name)
      .sort();
    assert.deepEqual(
      supervisors
        .map((n) =>
          n
            .replace(/^(dr|eng)[^a-z]*/i, "")
            .toLowerCase()
            .replace(/[^a-z0-9]/g, ""),
        )
        .sort(),
      project.supervisors
        .map((n) =>
          n
            .replace(/^(dr|eng)[^a-z]*/i, "")
            .toLowerCase()
            .replace(/[^a-z0-9]/g, ""),
        )
        .sort(),
    );
    assert.ok(!names.includes("حلا عواد"));
    assert.ok(project.source.files.length > 0);
    for (const f of project.source.files)
      assert.equal(new URL(f.url).hostname, "repository.najah.edu");
  }
  const current = table("project_students").filter((m) =>
    manifest.projects.some((p) => p.id === m.project_id && p.cohort === "current"),
  );
  assert.equal(new Set(current.map((m) => m.student_id)).size, current.length);
  assert.equal(table("projects").filter((p) => p.status === "COMPLETED").length, 15);
});
test("archive reports retain source identity, real file links and explicit synthetic supplements", () => {
  const docs = data.workspace.tables.find((t) => t.name === "report_documents").rows;
  for (const p of data.manifest.projects.filter((p) => p.cohort === "previous")) {
    const reports = docs.filter((d) => d.project_id === p.id);
    assert.equal(reports.filter((d) => d.kind === "FINAL").length, 1);
    assert.equal(reports.filter((d) => d.kind === "PRESENTATION").length, 1);
    assert.equal(reports.filter((d) => d.kind === "WEEKLY").length, 2);
    const final = reports.find((d) => d.kind === "FINAL").draft_content;
    assert.deepEqual(final.meta.students.map((m) => m.name).sort(), [...p.authors].sort());
    assert.equal(final.meta.source.repositoryItemId, p.source.repositoryItemId);
    assert.ok(final.sections.some((s) => s.provenance === "authored-demo-supplement"));
    assert.ok(reports.filter((d) => d.kind === "WEEKLY").every((d) => d.draft_content.synthetic));
  }
});
test("cohort importer rejects counts, source swaps and private/unrelated reports before writing", () => {
  for (const modify of [
    (d) => d.manifest.projects.pop(),
    (d) =>
      (d.workspace.tables.find((t) => t.name === "report_documents").rows[0].project_id =
        d.manifest.cropBot.id),
    (d) => (d.manifest.projects[0].source.sourceUrl = "https://other.example/x"),
  ]) {
    const copy = structuredClone(data);
    modify(copy);
    assert.throws(() => validate(copy));
  }
});

test(
  "prepared cohort database preserves counts and private local edits on replay",
  { skip: !process.env.COHORT_TEST_DATABASE_URL },
  async () => {
    const { Client } = require("pg"),
      { restore } = require("../../tools/repository-cohorts.cjs");
    const url = new URL(process.env.COHORT_TEST_DATABASE_URL);
    assert.ok(
      ["127.0.0.1", "localhost"].includes(url.hostname) &&
        /\/labassist_.*_test_demo$/.test(url.pathname),
    );
    const db = new Client({ connectionString: url.toString() });
    await db.connect();
    try {
      const counts = (
        await db.query(
          "SELECT (SELECT count(*) FROM labassist_student.projects) projects,(SELECT count(*) FROM labassist_student.projects WHERE status='COMPLETED') previous,(SELECT count(*) FROM labassist_student.report_documents WHERE seed_key LIKE 'REPO_COHORT_REPORT_%') reports",
        )
      ).rows[0];
      assert.deepEqual(counts, { projects: "40", previous: "15", reports: "60" });
      await db.query("BEGIN");
      const project = data.manifest.projects[0].id;
      await db.query(
        "UPDATE labassist_student.projects SET abstract='A collaborator local edit' WHERE id=$1",
        [project],
      );
      await db.query("SET CONSTRAINTS ALL IMMEDIATE");
      process.env.SHARED_PROJECT_DATA = "true";
      await restore(db, data);
      assert.equal(
        (await db.query("SELECT abstract FROM labassist_student.projects WHERE id=$1", [project]))
          .rows[0].abstract,
        "A collaborator local edit",
      );
    } finally {
      await db.query("ROLLBACK");
      await db.end();
    }
  },
);
