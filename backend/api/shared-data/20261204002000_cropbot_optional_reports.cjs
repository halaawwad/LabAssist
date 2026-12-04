exports.apply = async (db) => {
  if (process.env.SHARED_PROJECT_DATA !== "true" || process.env.NODE_ENV === "production") {
    const e = Error("Development shared project data required");
    e.code = "SHARED_DATA_PENDING";
    throw e;
  }
  await db.query(
    "UPDATE labassist_student.projects SET weekly_reports_start_on='2026-11-30' WHERE id='1000598e-774d-4988-ba83-6439058e33ee' AND name='CropBot' AND weekly_reports_start_on IS NULL",
  );
};
