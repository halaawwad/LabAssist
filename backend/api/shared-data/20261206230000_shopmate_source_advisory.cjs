// Portable advisory evidence only; no report, account, submission or approval changes.
const data = require("./20261206230000_shopmate_source_advisory.json");
exports.apply = async (db) => {
  if (process.env.SHARED_PROJECT_DATA !== "true" || process.env.NODE_ENV === "production") {
    const e = Error("Development shared data required");
    e.code = "SHARED_DATA_PENDING";
    throw e;
  }
  if (
    data.formatVersion !== 1 ||
    data.project_id !== "0e2ad4d5-f428-5b91-a644-53c4b52f2a03" ||
    data.result?.reviewSchema !== 2 ||
    !data.result.advisory ||
    data.result.sourceSha256 !== data.sha256
  )
    throw Error("Invalid source advisory evidence");
  const source = await db.query(
    "SELECT v.id FROM labassist_student.report_versions v JOIN labassist_student.report_documents d ON d.id=v.document_id JOIN labassist_student.projects p ON p.id=d.project_id JOIN labassist_student.project_source_documents src ON src.project_id=p.id AND src.kind='FINAL' WHERE v.id=$1 AND p.id=$2 AND p.name='ShopMate' AND src.sha256=$3",
    [data.version_id, data.project_id, data.sha256],
  );
  if (!source.rowCount)
    throw Error(
      "Expected unchanged ShopMate source and archived version; apply prior shared updates first",
    );
  const existing = await db.query(
    "SELECT status,result->>'sourceSha256' AS sha FROM labassist_student.report_check_runs WHERE id=$1",
    [data.id],
  );
  if (existing.rowCount) {
    if (existing.rows[0].status !== "SUCCEEDED" || existing.rows[0].sha !== data.sha256)
      throw Error("Advisory identity conflicts with local data");
    return;
  }
  const newer = await db.query(
    "SELECT id FROM labassist_student.report_check_runs WHERE version_id=$1 AND engine=$2 AND status='SUCCEEDED' AND result->>'reviewSchema'='2' AND result->>'sourceSha256'=$3 AND created_at>$4::timestamptz LIMIT 1",
    [data.version_id, data.engine, data.sha256, data.created_at],
  );
  if (newer.rowCount) return;
  await db.query(
    "INSERT INTO labassist_student.report_check_runs(id,version_id,requested_by,kind,engine,model,status) VALUES($1,$2,$3,'AI_ASSISTED',$4,$5,'PENDING')",
    [data.id, data.version_id, data.requested_by, data.engine, data.model],
  );
  await db.query(
    "UPDATE labassist_student.report_check_runs SET status='SUCCEEDED',result=$1::jsonb WHERE id=$2 AND status='PENDING'",
    [
      JSON.stringify({ ...data.result, capturedAt: data.created_at, sharedFromRunId: data.id }),
      data.id,
    ],
  );
};
