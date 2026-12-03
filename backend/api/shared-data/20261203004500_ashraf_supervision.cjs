// User-confirmed account alias: Ashraf Armoosh (7013) and Ashraf Armoush (7025).
// Consolidate supervisor assignments only; never combine projects or alter reports/memberships.
const primary='6e044423-bf5c-5630-a1ae-fd9c9d608bf0',alias='806e3496-8887-5a84-a5b8-20e02241c2cb',crop='1000598e-774d-4988-ba83-6439058e33ee';
exports.apply=async db=>{
 if(process.env.SHARED_PROJECT_DATA!=='true'||process.env.NODE_ENV==='production'){const e=Error('Enable development shared project data');e.code='SHARED_DATA_PENDING';throw e;}
 const accounts=await db.query("SELECT id FROM labassist_student.accounts WHERE id=ANY($1::uuid[]) AND role='SUPERVISOR'",[[primary,alias]]);
 if(accounts.rowCount!==2)throw Error('Expected both source Ashraf supervisor accounts');
 const members=await db.query('SELECT student_id FROM labassist_student.project_students WHERE project_id=$1 AND left_at IS NULL',[crop]);
 if(members.rowCount!==2||!members.rows.some(r=>r.student_id==='384cd7ee-25cf-469f-97e8-27e56c7f5c04')||!members.rows.some(r=>r.student_id==='17f02c3a-685f-4f46-8e94-fa438c3e4ba0'))throw Error('Expected Noor and Hala CropBot group');
 await db.query('INSERT INTO labassist_student.project_supervisors(project_id,supervisor_id) SELECT project_id,$1::uuid FROM labassist_student.project_supervisors WHERE supervisor_id=$2 ON CONFLICT DO NOTHING',[primary,alias]);
 await db.query('DELETE FROM labassist_student.project_supervisors WHERE supervisor_id=$1',[alias]);
 await db.query('INSERT INTO labassist_student.project_supervisors(project_id,supervisor_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[crop,primary]);
};
