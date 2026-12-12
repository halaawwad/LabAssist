// Explicit historical demonstration checklist, not an actual university assessment.
exports.apply = async (db) => {
  if (process.env.SHARED_PROJECT_DATA !== "true" || process.env.NODE_ENV === "production") {
    const e = Error("Development shared data required");
    e.code = "SHARED_DATA_PENDING";
    throw e;
  }
  const project = "0e2ad4d5-f428-5b91-a644-53c4b52f2a03",
    id = "00ad776c-a3a1-5c15-a8b4-d357e8039c74";
  const row = (
    await db.query(
      "SELECT s.version_id FROM labassist_student.report_documents d JOIN labassist_student.report_submissions s ON s.document_id=d.id AND s.state='SUBMITTED' JOIN labassist_student.project_source_documents src ON src.project_id=d.project_id AND src.kind='FINAL' WHERE d.project_id=$1 AND d.kind='FINAL'",
      [project],
    )
  ).rows[0];
  if (!row) throw Error("Completed source-backed ShopMate report is required");
  if (
    (await db.query("SELECT 1 FROM labassist_student.report_check_runs WHERE id=$1", [id])).rowCount
  )
    return;
  const disabled = (
    await db.query(
      "SELECT 1 FROM pg_trigger WHERE tgrelid='labassist_student.report_check_runs'::regclass AND NOT tgisinternal AND tgenabled<>'O'",
    )
  ).rowCount;
  if (disabled) throw Error("Review disabled check triggers first");
  const result = {
    criteria: Object.fromEntries(
      [
        "problem",
        "objectives",
        "requirements",
        "constraints",
        "architecture",
        "implementation",
        "verification",
        "results",
        "discussion",
        "conclusions",
        "references",
      ].map((k) => [k, true]),
    ),
    demo: true,
    notice:
      "Synthetic manual coverage checklist for the archived demo, not an official grade or ABET approval.",
  };
  await db.query("ALTER TABLE labassist_student.report_check_runs DISABLE TRIGGER USER");
  await db.query(
    "INSERT INTO labassist_student.report_check_runs(id,version_id,requested_by,kind,engine,status,result,created_at,finished_at) VALUES($1,$2,'6e044423-bf5c-5630-a1ae-fd9c9d608bf0','ABET','labassist-supervisor-checklist-v1','SUCCEEDED',$3::jsonb,'2026-02-21T11:00:00Z','2026-02-21T11:00:01Z')",
    [id, row.version_id, JSON.stringify(result)],
  );
  await db.query("ALTER TABLE labassist_student.report_check_runs ENABLE TRIGGER USER");
};
