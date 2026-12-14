/** Additive local-only knowledge publication. Never writes accounts, circuits or versions. */
require('./env.cjs');
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),{Client}=require('pg');
const {checksum,validate,validateLibrary}=require('./wiring-knowledge-seed.cjs');
const dir=path.join(__dirname,'../src/circuit-advisory/data');
const read=file=>JSON.parse(fs.readFileSync(path.join(dir,file),'utf8'));
const runtimeSource=fs.readFileSync(path.join(__dirname,'../src/circuit-advisory/runtime-release.ts'),'utf8');
const activeManifest=runtimeSource.match(/from ['"]\.\/data\/(wiring-runtime\.v[0-9]+\.json)['"]/);
if(!activeManifest)throw Error('Active runtime manifest binding required');
const manifest=read(activeManifest[1]);
const releases=manifest.releases.map(r=>{const p=read(r.file);if(p.version!==r.version||checksum(p)!==r.checksum)throw Error('Manifest checksum mismatch');return p;});
validate(releases[0]);const library=read('wiring-circuit-library.v6.json');validateLibrary(library);
releases.push(read('wiring-runtime.v13.json'),read('wiring-runtime.v12.json'),read('wiring-runtime.v11.json'),read('wiring-runtime.v9.json'),read('wiring-component-knowledge.v7-r1.json'),library,JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir,'wiring-circuit-library.canonical.v6.json.gz')),{maxOutputLength:50*1024*1024})),manifest);
async function publish(){
 const isolated=process.argv.includes('--isolated-v32');
 const target=isolated?'isolated-v32':process.argv.includes('--runtime')?'runtime':'test';
 const u=new URL(target==='runtime'?process.env.DATABASE_URL:process.env.TEST_DATABASE_URL);
 if(target==='test')u.pathname='/labassist_wiring_knowledge_test';
 if(process.env.NODE_ENV==='production'||!['localhost','127.0.0.1'].includes(u.hostname)||!(isolated?['labassist_mentor_v32_test']:['labassist_sprint1_preview_mwib0cng','labassist_wiring_knowledge_test']).includes(u.pathname.slice(1)))throw Error('Named local development database required');
 const db=new Client({connectionString:u.toString()});await db.connect();
 try{
 await db.query('BEGIN');await db.query("SELECT pg_advisory_xact_lock(hashtext('labassist-wiring-runtime-publication'))");
 const before=(await db.query('SELECT version,checksum,payload FROM labassist_student.wiring_knowledge_releases')).rows;
 for(const row of before)if(checksum(row.payload)!==row.checksum)throw Error('Historical database release checksum invalid');
 let inserted=0;
 for(const p of releases){const digest=checksum(p),old=before.find(r=>r.version===p.version);if(old&&old.checksum!==digest)throw Error('Immutable release differs: '+p.version);if(!old){await db.query('INSERT INTO labassist_student.wiring_knowledge_releases(version,checksum,payload) VALUES($1,$2,$3::jsonb)',[p.version,digest,JSON.stringify(p)]);inserted++;}}
 const after=(await db.query('SELECT version,checksum,payload FROM labassist_student.wiring_knowledge_releases')).rows;
 for(const old of before)if(!after.some(r=>r.version===old.version&&r.checksum===old.checksum))throw Error('Historical release lost');
 for(const p of releases)if(!after.some(r=>r.version===p.version&&r.checksum===checksum(p)&&checksum(r.payload)===r.checksum))throw Error('Publication verification failed');
 await db.query('COMMIT');
 const result={database:u.pathname.slice(1),runtimeVersion:manifest.version,baseVersion:manifest.baseVersion,inserted,beforeReleases:before.length,afterReleases:after.length,oldReleasesPreserved:true,knowledgeOnlyInsert:true,manifestChecksum:checksum(manifest)};
 fs.writeFileSync(path.join(__dirname,'../../../docs/acceptance/wiring-runtime-'+target+'.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
 }catch(e){await db.query('ROLLBACK');throw e;}finally{await db.end();}
}
module.exports={releases,manifest};
if(require.main===module)publish().catch(e=>{console.error(e.message);process.exitCode=1});
