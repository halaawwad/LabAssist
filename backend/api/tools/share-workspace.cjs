// Export only non-authentication project state. Never export credentials, messages, or file contents.
require('./env.cjs');
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const {hash,assertDataset,publicRow}=require('./shared-data.cjs');
const tables=['projects','project_tasks','project_issues','project_work_events','project_budgets','project_bom_items','project_expenses','project_expense_lines','report_documents','report_versions','report_submissions','report_feedback'];
const version=process.env.SHARED_DATA_VERSION||new Date().toISOString().replace(/[-:TZ.]/g,'').slice(0,14);
if(!/^\d{14}$/.test(version))throw Error('Use a 14-digit shared data version');
const container=process.env.SHARED_SOURCE_CONTAINER||'labassist-auth-sprint1-postgres-1',database=process.env.SHARED_SOURCE_DATABASE||process.env.POSTGRES_DB,user=process.env.POSTGRES_USER||'labassist_owner';
if(!/^labassist[-_a-z0-9]+$/.test(container)||!/^labassist_[a-z0-9_]+$/.test(database||'')||process.env.NODE_ENV==='production')throw Error('Explicit local LabAssist development source required');
const docker=process.env.DOCKER_BIN||(process.platform==='win32'?'C:/Program Files/Docker/Docker/resources/bin/docker.exe':'docker');
const query=sql=>JSON.parse(cp.execFileSync(docker,['exec',container,'psql','-U',user,'-d',database,'-Atc',`SELECT COALESCE(jsonb_agg(q),'[]') FROM (${sql}) q`],{encoding:'utf8',maxBuffer:32*1024*1024}));
const data={formatVersion:1,exportedAt:new Date().toISOString(),tables:tables.map(name=>{const pk=query(`SELECT a.attname FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=ANY(i.indkey) WHERE i.indrelid='labassist_student.${name}'::regclass AND i.indisprimary ORDER BY array_position(i.indkey,a.attnum)`).map(r=>r.attname);const rows=query(`SELECT to_jsonb(t) row FROM labassist_student.${name} t`).map(r=>publicRow(name,r.row));rows.sort((a,b)=>JSON.stringify(pk.map(k=>a[k])).localeCompare(JSON.stringify(pk.map(k=>b[k]))));return {name,pk,rows};})};
data.digest=hash(data.tables);assertDataset(data);
const raw=JSON.stringify(data);if(/gsk_[A-Za-z0-9]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|"(?:password_hash|token_hash|refresh_token|smtp_password)"/i.test(raw))throw Error('Secret pattern found; nothing exported');
const target=path.resolve(__dirname,'../shared-data',version+'_workspace_sync.json');if(fs.existsSync(target))throw Error('Published snapshots are immutable; choose a new version');
fs.writeFileSync(target,JSON.stringify(data,null,2)+'\n',{flag:'wx'});
fs.writeFileSync(target.replace(/\.json$/,'.cjs'),`const {apply}=require('../tools/shared-data.cjs');\nconst data=require('./${path.basename(target)}');\nexports.apply=async client=>{if(process.env.SHARED_PROJECT_DATA!=='true'||process.env.NODE_ENV==='production'){const error=Error('Enable development shared data');error.code='SHARED_DATA_PENDING';throw error;}await apply(client,data,true,true);};\n`,{flag:'wx'});
console.log(JSON.stringify({dataset:path.basename(target),tables:data.tables.map(t=>({name:t.name,rows:t.rows.length})),excluded:'Accounts, credentials, sessions, mail, private chat and file contents'}));
