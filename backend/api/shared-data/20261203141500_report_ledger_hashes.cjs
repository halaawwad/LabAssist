// Normalize only untouched cohort report ledger metadata to the shared loader's existing comparison contract.
// No report row, content, version, submission, or database conflict rule is changed.
const {hash,comparable}=require('../tools/shared-data.cjs');
exports.apply=async db=>{
 if(process.env.SHARED_PROJECT_DATA!=='true'||process.env.NODE_ENV==='production'){const error=Error('Development shared data required');error.code='SHARED_DATA_PENDING';throw error;}
 for(const name of ['report_documents','report_versions','report_submissions']){
  const records=await db.query('SELECT record_key,local_hash FROM labassist_shared.records WHERE table_name=$1 FOR UPDATE',[name]);
  for(const record of records.rows){
   const id=record.record_key.id;if(typeof id!=='string'||!/^[a-f0-9-]{36}$/i.test(id))throw Error('Unexpected report ledger key');
   const result=await db.query(`SELECT to_jsonb(t) row FROM labassist_student.${name} t WHERE id=$1 FOR SHARE`,[id]);
   if(!result.rowCount)continue;
   const current=result.rows[0].row;
   if(hash(current)!==record.local_hash)continue; // Preserve any locally changed report and its conflict signal.
   await db.query('UPDATE labassist_shared.records SET local_hash=$1 WHERE table_name=$2 AND record_key=$3::jsonb AND local_hash=$4',[hash(comparable(name,current)),name,JSON.stringify(record.record_key),record.local_hash]);
  }
 }
};
