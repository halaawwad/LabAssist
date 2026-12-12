const { apply } = require("../tools/shared-data.cjs");
const data = require("./20261204001000_shopmate_completed_demo.json");
exports.apply = async (db) => {
  if (process.env.SHARED_PROJECT_DATA !== "true" || process.env.NODE_ENV === "production") {
    const error = Error("Development shared data required");
    error.code = "SHARED_DATA_PENDING";
    throw error;
  }
  const project = "0e2ad4d5-f428-5b91-a644-53c4b52f2a03";
  const actual = await db.query(
    "SELECT p.status,(SELECT count(*)::int FROM labassist_student.project_students s WHERE s.project_id=p.id AND s.left_at IS NULL) students FROM labassist_student.projects p WHERE p.id=$1 AND p.name='ShopMate'",
    [project],
  );
  if (actual.rows[0]?.status !== "COMPLETED" || actual.rows[0]?.students !== 2)
    throw Error("Expected existing completed ShopMate group with two original students");
  await apply(db, data, true, true);
};
