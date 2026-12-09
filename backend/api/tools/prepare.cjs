require('./env.cjs');
const {Client}=require('pg'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),cp=require('node:child_process');
(async()=>{
 const base=path.resolve(__dirname,'..');const sql=fs.readFileSync(path.join(base,'prisma/migrations/00000000000000_baseline/migration.sql'));
 const expected=crypto.createHash('sha256').update(sql).digest('hex');
 const c=new Client({connectionString:process.env.DATABASE_URL});await c.connect();let adopted=false;
 try{
  await c.query("SELECT pg_advisory_lock(hashtext('labassist-db-prepare'))");
  const result=await c.query("SELECT to_regclass('labassist_student._prisma_migrations') tracked,to_regclass('public.labassist_bootstrap') marker,to_regnamespace('labassist_student') app_schema");
  if(result.rows[0].tracked){const done=await c.query("SELECT 1 FROM labassist_student._prisma_migrations WHERE migration_name='00000000000000_baseline' AND finished_at IS NOT NULL AND rolled_back_at IS NULL");if(!done.rowCount)throw Error('Existing migration history needs manual review. No baseline was changed.');}
  else if(result.rows[0].marker) {
   const marker=await c.query('SELECT baseline_sha256 FROM public.labassist_bootstrap');if(marker.rows.length!==1||marker.rows[0].baseline_sha256!==expected)throw Error('Baseline checksum differs. Review before adopting this database.');
   adopted=true;
  } else if(!result.rows[0].app_schema) {
   const existing=await c.query("SELECT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname NOT IN ('public','information_schema') AND nspname NOT LIKE 'pg\\_%') OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f','S')) AS present");
   if(existing.rows[0].present)throw Error('Database is not empty. Back up and review it before initialization.');
   await c.query(sql.toString('utf8'));
   adopted=true;
  } else {
   throw Error('No verified Compose bootstrap marker. Back up and review the existing database; baseline was not applied.');
  }
  const cli=path.join(base,'node_modules/prisma/build/index.js');
  if(adopted)cp.execFileSync(process.execPath,[cli,'migrate','resolve','--applied','00000000000000_baseline'],{cwd:base,stdio:'inherit'});
  cp.execFileSync(process.execPath,[cli,'migrate','deploy'],{cwd:base,stdio:'inherit'});
  console.log(JSON.stringify(await require('./wiring-knowledge-seed.cjs').apply(c)));
 }finally{await c.end();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
