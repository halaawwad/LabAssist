const fs=require('node:fs');
const {Client}=require('pg');
const argon=require('argon2');
(async()=>{
 const url=new URL(process.env.TEST_DATABASE_URL||'');
 if(!['127.0.0.1','localhost'].includes(url.hostname)||!url.pathname.endsWith('_test'))throw Error('Explicit local disposable TEST_DATABASE_URL ending _test required.');
 const password=process.env.REPORT_LOAD_PASSWORD;
 if(!password||password.length<12)throw Error('Private REPORT_LOAD_PASSWORD of 12+ characters required.');
 const output=process.env.REPORT_LOAD_USERS_FILE;
 if(!output)throw Error('Private REPORT_LOAD_USERS_FILE required. Never commit generated credentials.');
 const db=new Client({connectionString:url.href});await db.connect();
 try{
  const students=(await db.query(`SELECT a.id,a.role,a.email AS identifier,p.project_id AS "projectId" FROM labassist_student.accounts a JOIN labassist_student.project_students p ON p.student_id=a.id AND p.left_at IS NULL JOIN labassist_student.projects pr ON pr.id=p.project_id WHERE a.role='STUDENT' AND pr.status NOT IN ('ARCHIVED','COMPLETED') ORDER BY a.id LIMIT 30`)).rows;
  const supervisors=(await db.query(`SELECT DISTINCT ON(a.id) a.id,a.role,a.employee_number AS identifier,p.project_id AS "projectId" FROM labassist_student.accounts a JOIN labassist_student.project_supervisors p ON p.supervisor_id=a.id WHERE a.role='SUPERVISOR' ORDER BY a.id,p.project_id LIMIT 5`)).rows;
  const workshop=(await db.query(`SELECT id,role,employee_number AS identifier FROM labassist_student.accounts WHERE role='WORKSHOP_MANAGER' ORDER BY id LIMIT 1`)).rows;
  if(students.length!==30||supervisors.length!==5||workshop.length!==1)throw Error('Shared cohort data is required: 30 students, 5 supervisors and 1 workshop manager.');
  const users=[...students,...supervisors,...workshop],hash=await argon.hash(password);
  await db.query('BEGIN');
  try{await db.query(`UPDATE labassist_student.accounts SET status='ACTIVE',password_hash=$1,activated_at=COALESCE(activated_at,now()) WHERE id=ANY($2::uuid[])`,[hash,users.map(u=>u.id)]);await db.query('COMMIT');}catch(error){await db.query('ROLLBACK');throw error;}
  fs.writeFileSync(output,JSON.stringify(users.map(u=>({...u,password,projectId:u.projectId||students[0].projectId}))),{mode:0o600});
  console.log('Prepared isolated report load actors: 30 students, 5 supervisors, 1 workshop manager. No mail sent.');
 }finally{await db.end();}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
