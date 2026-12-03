const { apply, hash, assertDataset } = require("./shared-data.cjs");
const reports = ["report_documents", "report_versions", "report_submissions"];
const quote = (s) => '"' + s.replaceAll('"', '""') + '"';
function validate(data) {
  if (data.formatVersion !== 1 || data.workspace.digest !== hash(data.workspace.tables))
    throw Error("Invalid cohort data");
  const { manifest, workspace } = data;
  if (
    manifest.projects.length !== 39 ||
    manifest.projects.filter((p) => p.cohort === "current").length !== 24 ||
    manifest.projects.filter((p) => p.cohort === "previous").length !== 15
  )
    throw Error("Expected CropBot + 24 current + 15 previous projects");
  const groups = workspace.tables.find((t) => t.name === "projects").rows;
  if (
    groups.length !== 40 ||
    !groups.some((p) => p.id === manifest.cropBot.id && p.name === "CropBot")
  )
    throw Error("CropBot identity must be preserved");
  const docRows = workspace.tables.find((t) => t.name === "report_documents").rows;
  const previous = new Set(
    manifest.projects.filter((p) => p.cohort === "previous").map((p) => p.id),
  );
  const seen = new Set();
  for (const p of manifest.projects) {
    if (
      seen.has(p.source.repositoryItemId) ||
      !p.authors.length ||
      !p.supervisors.length ||
      new URL(p.source.sourceUrl).hostname !== "repository.najah.edu"
    )
      throw Error("Invalid source group");
    seen.add(p.source.repositoryItemId);
  }
  if (
    docRows.length !== 60 ||
    docRows.some(
      (r) => !previous.has(r.project_id) || !r.seed_key?.startsWith("REPO_COHORT_REPORT_"),
    )
  )
    throw Error("Only declared archive demonstration reports can be restored");
  const ids = new Set(docRows.map((r) => r.id));
  const versions = workspace.tables.find((t) => t.name === "report_versions").rows;
  if (versions.length !== 60 || versions.some((r) => !ids.has(r.document_id)))
    throw Error("Invalid cohort report versions");
  const vids = new Set(versions.map((r) => r.id));
  const subs = workspace.tables.find((t) => t.name === "report_submissions").rows;
  if (
    subs.length !== 60 ||
    subs.some(
      (r) =>
        !ids.has(r.document_id) ||
        !vids.has(r.version_id) ||
        !r.seed_key?.startsWith("REPO_COHORT_SUBMISSION_"),
    )
  )
    throw Error("Invalid cohort submissions");
  const core = workspace.tables.filter((t) => !reports.includes(t.name));
  assertDataset({ formatVersion: 1, tables: core, digest: hash(core) });
  return core;
}
async function restore(client, data) {
  if (process.env.SHARED_PROJECT_DATA !== "true" || process.env.NODE_ENV === "production")
    throw Error("Cohort fixtures are development-only");
  const core = validate(data);
  const disabled = await client.query(
    "SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='labassist_student' AND NOT t.tgisinternal AND t.tgenabled<>'O' AND c.relname=ANY($1::text[])",
    [reports],
  );
  if (disabled.rowCount)
    throw Error("Review disabled report triggers before importing cohort fixtures");
  await apply(client, { formatVersion: 1, tables: core, digest: hash(core) }, true, true);
  for (const name of reports)
    await client.query(`ALTER TABLE labassist_student.${quote(name)} DISABLE TRIGGER USER`);
  for (const name of reports)
    for (const row of data.workspace.tables.find((t) => t.name === name).rows) {
      const key = JSON.stringify({ id: row.id }),
        sourceHash = hash(row);
      const prior = (
        await client.query(
          "SELECT source_hash FROM labassist_shared.records WHERE table_name=$1 AND record_key=$2::jsonb",
          [name, key],
        )
      ).rows[0];
      if (prior) {
        if (prior.source_hash !== sourceHash)
          throw Error("Published cohort reports are immutable; use a new version");
        continue;
      }
      const exists = await client.query(
        `SELECT 1 FROM labassist_student.${quote(name)} WHERE id=$1`,
        [row.id],
      );
      if (exists.rowCount) throw Error("Existing report collision; no private report was modified");
      const cols = Object.keys(row).map(quote).join(",");
      await client.query(
        `INSERT INTO labassist_student.${quote(name)} (${cols}) SELECT ${cols} FROM jsonb_populate_record(NULL::labassist_student.${quote(name)},$1::jsonb)`,
        [JSON.stringify(row)],
      );
      const current = (
        await client.query(
          `SELECT to_jsonb(t) row FROM labassist_student.${quote(name)} t WHERE id=$1`,
          [row.id],
        )
      ).rows[0].row;
      await client.query(
        "INSERT INTO labassist_shared.records(table_name,record_key,source_hash,local_hash,source_row) VALUES($1,$2::jsonb,$3,$4,$5::jsonb)",
        [name, key, sourceHash, hash(current), JSON.stringify(row)],
      );
    }
  for (const name of reports)
    await client.query(`ALTER TABLE labassist_student.${quote(name)} ENABLE TRIGGER USER`);
  await client.query("SET CONSTRAINTS ALL IMMEDIATE");
}
module.exports = { validate, restore };
