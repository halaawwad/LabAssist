/** Sets up only the existing synthetic D student created by learning-mentor-wiring.spec.ts. */
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {Client}=require('../../backend/api/node_modules/pg');
(async()=>{
 const fixture=JSON.parse(fs.readFileSync('.local/mentor-v32-fixture.json','utf8'));
 const url=process.env.TEST_DATABASE_URL;
 if(!url||process.env.NODE_ENV==='production'||!['127.0.0.1','localhost'].includes(new URL(url).hostname)||new URL(url).pathname!=='/labassist_mentor_v32_test')throw Error('Named disposable database required');
 const api='http://127.0.0.1:3112/v1',db=new Client({connectionString:url});await db.connect();
 try{
  const email='s20260104@stu.najah.edu';
  const login=await fetch(api+'/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({role:'STUDENT',identifier:email,password:fixture.password})});assert.equal(login.status,201);
  const session=await login.json();assert.equal(session.account.id,fixture.ids.d,'API and disposable fixture must refer to the same account');
  const headers={authorization:'Bearer '+session.accessToken,'content-type':'application/json'};
  const home=await(await fetch(api+'/learning-hub',{headers})).json();
  const project=(await db.query('SELECT project_id FROM labassist_student.project_students WHERE student_id=$1',[fixture.ids.d])).rows[0]?.project_id;assert(project);
  let workspace=home.workspaces.find(w=>w.status==='ACTIVE')?.id;
  if(!workspace){const response=await fetch(api+'/learning-hub/workspaces',{method:'POST',headers,body:JSON.stringify({projectId:project,title:'Isolated electrical acceptance',focus:'HARDWARE_EMBEDDED'})});assert.equal(response.status,201);workspace=(await response.json()).id;}
  fs.writeFileSync('.local/mentor-v32-fixture-d.json',JSON.stringify({...fixture,email,studentNumber:'20260104',workspace,project}));
  console.log('Synthetic disposable account ready; no student passwords or circuit records changed.');
 }finally{await db.end();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
