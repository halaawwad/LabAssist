// Record the new snapshot only for rows whose current public values already equal it.
// This metadata-only adoption never writes application rows or relaxes conflict detection.
const {assertDataset,hash,comparable}=require('../tools/shared-data.cjs');
const data=require('./20261203143000_workspace_sync.json');
const quote=value=>'"'+value.replaceAll('"','""')+'"';
exports.apply=async db=>{
 if(process.env.SHARED_PROJECT_DATA!=='true'||process.env.NODE_ENV==='production'){const error=Error('Development shared data required');error.code='SHARED_DATA_PENDING';throw error;}
 assertDataset(data);
 for(const table of data.tables)for(const incoming of table.rows){
  const key=Object.fromEntries(table.pk.map(k=>[k,incoming[k]]));
  const where=table.pk.map((k,i)=>quote(k)+'=$'+(i+1)).join(' AND ');
  const result=await db.query('SELECT to_jsonb(t) row FROM labassist_student.'+quote(table.name)+' t WHERE '+where+' FOR SHARE',table.pk.map(k=>incoming[k]));
  if(!result.rowCount)continue;
  const current=result.rows[0].row;
  const projected=Object.fromEntries(Object.keys(incoming).map(k=>[k,current[k]]));
  if(hash(comparable(table.name,projected))!==hash(comparable(table.name,incoming)))continue;
  await db.query('INSERT INTO labassist_shared.records(table_name,record_key,source_hash,local_hash,source_row) VALUES($1,$2::jsonb,$3,$4,$5::jsonb) ON CONFLICT(table_name,record_key) DO UPDATE SET source_hash=excluded.source_hash,local_hash=excluded.local_hash,source_row=excluded.source_row',[table.name,JSON.stringify(key),hash(incoming),hash(comparable(table.name,current)),JSON.stringify(incoming)]);
 }
};
