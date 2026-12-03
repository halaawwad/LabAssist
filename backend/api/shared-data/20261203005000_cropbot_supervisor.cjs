// User approved replacing only CropBot's placeholder supervisor with Ashraf 7013.
exports.apply=async db=>{
 if(process.env.SHARED_PROJECT_DATA!=='true'||process.env.NODE_ENV==='production'){const e=Error('Enable development shared project data');e.code='SHARED_DATA_PENDING';throw e;}
 const exists=await db.query('SELECT project_id FROM labassist_student.project_supervisors WHERE project_id=$1 AND supervisor_id=$2',['1000598e-774d-4988-ba83-6439058e33ee','6e044423-bf5c-5630-a1ae-fd9c9d608bf0']);
 if(exists.rowCount!==1)throw Error('Ashraf must be assigned before removing the placeholder');
 await db.query('DELETE FROM labassist_student.project_supervisors WHERE project_id=$1 AND supervisor_id=$2',['1000598e-774d-4988-ba83-6439058e33ee','7355d131-238c-4e4e-8a92-0f8b873a4f58']);
};
