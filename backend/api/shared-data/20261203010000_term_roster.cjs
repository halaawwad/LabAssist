// Derive semester rosters from existing enrollments and group assignments; retain account histories.
exports.apply=async db=>{
 if(process.env.SHARED_PROJECT_DATA!=='true'||process.env.NODE_ENV==='production'){const e=Error('Enable development shared project data');e.code='SHARED_DATA_PENDING';throw e;}
 await db.query('INSERT INTO labassist_student.term_account_memberships(term_id,account_id) SELECT term_id,student_id FROM labassist_student.student_enrollments UNION SELECT p.term_id,ps.supervisor_id FROM labassist_student.project_supervisors ps JOIN labassist_student.projects p ON p.id=ps.project_id ON CONFLICT DO NOTHING');
 await db.query("INSERT INTO labassist_student.term_account_memberships(term_id,account_id) SELECT t.id,a.id FROM labassist_student.academic_terms t CROSS JOIN labassist_student.accounts a WHERE a.role='WORKSHOP_MANAGER' AND a.status='ACTIVE' AND t.starts_on<=(now() AT TIME ZONE t.timezone)::date AND (t.ends_on IS NULL OR t.ends_on>=(now() AT TIME ZONE t.timezone)::date) ON CONFLICT DO NOTHING");
 // The user confirmed that these two spellings refer to Ashraf, account 7013.
 const alias='806e3496-8887-5a84-a5b8-20e02241c2cb',primary='6e044423-bf5c-5630-a1ae-fd9c9d608bf0';
 const present=await db.query('SELECT id FROM labassist_student.accounts WHERE id=$1',[primary]);
 if(present.rowCount){await db.query('INSERT INTO labassist_student.term_account_memberships(term_id,account_id,registered_at,left_at,created_by) SELECT term_id,$1::uuid,registered_at,left_at,created_by FROM labassist_student.term_account_memberships WHERE account_id=$2 ON CONFLICT DO NOTHING',[primary,alias]);await db.query('DELETE FROM labassist_student.term_account_memberships WHERE account_id=$1',[alias]);}
};
