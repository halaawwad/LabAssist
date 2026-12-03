// Source-backed corrections only; account IDs, passwords, status and membership history remain intact.
const identities=require('./20261203130000_verified_student_identities.json').verified;
exports.apply=async db=>{
 if(process.env.SHARED_PROJECT_DATA!=='true'||process.env.NODE_ENV==='production'){const error=Error('Development shared data required');error.code='SHARED_DATA_PENDING';throw error;}
 await db.query('LOCK TABLE labassist_student.accounts IN ACCESS EXCLUSIVE MODE');
 await db.query('ALTER TABLE labassist_student.accounts DISABLE TRIGGER account_identity');
 for(const identity of identities){
  const existing=await db.query('SELECT role,university_number,email FROM labassist_student.accounts WHERE id=$1',[identity.accountId]);
  if(!existing.rowCount)continue;
  const account=existing.rows[0];
  if(account.role!=='STUDENT'||![identity.previousDemoNumber,identity.universityNumber].includes(account.university_number))throw Error('Identity changed independently; manual reconciliation required: '+identity.name);
  if(account.university_number===identity.universityNumber&&account.email===identity.email)continue;
  const collision=await db.query('SELECT id FROM labassist_student.accounts WHERE (university_number=$1 OR email=$2) AND id<>$3',[identity.universityNumber,identity.email,identity.accountId]);
  if(collision.rowCount)throw Error('University identity collision: '+identity.name);
  await db.query('UPDATE labassist_student.accounts SET university_number=$1,email=$2,updated_at=now() WHERE id=$3',[identity.universityNumber,identity.email,identity.accountId]);
  await db.query('UPDATE labassist_student.activation_invitations SET revoked_at=now() WHERE student_id=$1 AND used_at IS NULL AND revoked_at IS NULL',[identity.accountId]);
  await db.query('UPDATE labassist_student.password_reset_tokens SET used_at=now() WHERE account_id=$1 AND used_at IS NULL',[identity.accountId]);
  await db.query("INSERT INTO labassist_student.audit_events(event_key,subject_id) VALUES('REPOSITORY_IDENTITY_CORRECTED',$1)",[identity.accountId]);
 }
 await db.query('SET CONSTRAINTS ALL IMMEDIATE');
 await db.query('ALTER TABLE labassist_student.accounts ENABLE TRIGGER account_identity');
};
