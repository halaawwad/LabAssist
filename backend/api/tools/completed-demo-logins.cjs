// Explicit local preview logins only; no mail queue or transport is used.
require("./env.cjs");
const { Client } = require("pg"),
  argon = require("argon2");
(async () => {
  const url = new URL(process.env.DATABASE_URL || "");
  if (
    process.env.NODE_ENV === "production" ||
    !["localhost", "127.0.0.1", "postgres"].includes(url.hostname) ||
    !url.pathname.startsWith("/labassist_") ||
    process.env.SHARED_PROJECT_DATA !== "true"
  )
    throw Error("Explicit local shared-development database required");
  const password = process.env.DEMO_ACCOUNT_PASSWORD || "";
  if (password.length < 12)
    throw Error("Set DEMO_ACCOUNT_PASSWORD privately (at least 12 characters)");
  const db = new Client({ connectionString: url.toString() });
  await db.connect();
  try {
    await db.query("BEGIN");
    const rows = await db.query(
      "SELECT a.id FROM labassist_student.accounts a JOIN labassist_student.project_students s ON s.student_id=a.id JOIN labassist_student.projects p ON p.id=s.project_id WHERE p.id='0e2ad4d5-f428-5b91-a644-53c4b52f2a03' AND p.status='COMPLETED' AND s.left_at IS NULL AND a.id=ANY($1::uuid[]) FOR UPDATE OF a",
      [["bf4447b8-1dd6-5f7b-ae48-a0bc1ae3fc3c", "ea3e22e7-6186-50c4-ab08-695259e76593"]],
    );
    if (rows.rowCount !== 2) throw Error("Expected existing ShopMate students");
    const hash = await argon.hash(password);
    const result = await db.query(
      "UPDATE labassist_student.accounts SET status='ACTIVE',password_hash=$1,activated_at=coalesce(activated_at,now()),updated_at=now() WHERE id=ANY($2::uuid[]) AND status IN ('PENDING_ACTIVATION','REFERENCE_ONLY') AND password_hash IS NULL",
      [hash, rows.rows.map((r) => r.id)],
    );
    await db.query("COMMIT");
    console.log(
      "New demo logins: " +
        result.rowCount +
        ". Existing active credentials preserved; no email sent.",
    );
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    await db.end();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
