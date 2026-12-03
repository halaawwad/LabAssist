// The individual-supervision migration precedes fixture loading. Fill only unambiguous missing assignments afterwards.
const data=require('./20261203143000_workspace_sync.json');
exports.apply=async db=>{
 if(process.env.SHARED_PROJECT_DATA!=='true'||process.env.NODE_ENV==='production'){const error=Error('Development shared data required');error.code='SHARED_DATA_PENDING';throw error;}
 const projectIds=data.tables.find(table=>table.name==='projects').rows.map(project=>project.id);
 await db.query(`UPDATE labassist_student.project_students m SET supervisor_id=s.supervisor_id
 FROM (SELECT project_id,min(supervisor_id::text)::uuid supervisor_id FROM labassist_student.project_supervisors
 WHERE project_id=ANY($1::uuid[]) GROUP BY project_id HAVING count(*)=1) s
 WHERE m.project_id=s.project_id AND m.left_at IS NULL AND m.supervisor_id IS NULL`,[projectIds]);
};
