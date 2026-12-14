/** Real student catalog button, API, job worker, PostgreSQL and WebGL; providers controlled. */
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import * as argon2 from 'argon2';
import { chromium } from 'playwright-core';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/configure-app';
import { Database } from '../../src/database/database.service';
import { RUNTIME_RELEASE } from '../../src/circuit-advisory/runtime-release';
import { knowledgeChecksum } from '../../src/circuit-advisory/knowledge-store';
import * as ai from '../../src/suggest/aiEngine';
import * as sources from '../../src/generated-catalog/technical-sources';
import * as pdf from '../../src/generated-catalog/pdf-evidence';

async function port():Promise<number> {const server=createServer();await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const value=(server.address() as {port:number}).port;await new Promise<void>((r,j)=>server.close(e=>e?j(e):r()));return value;}
it('generates from the student catalog and opens the approved model in the lab',async()=>{
  if(!process.env.DATABASE_URL?.includes('_test')) throw new Error('Dedicated test database required');
  const oldStrict=process.env.WIRING_RUNTIME_STRICT;
  const oldKey=process.env.GEMINI_API_KEY,oldMailKey=process.env.MAIL_ENCRYPTION_KEY;process.env.GEMINI_API_KEY='offline-ui-test';process.env.MAIL_ENCRYPTION_KEY='a'.repeat(64);
  const frontendPort=await port(),apiPort=await port(), origin=`http://127.0.0.1:${frontendPort}`, api=`http://127.0.0.1:${apiPort}`;
  const module=await Test.createTestingModule({imports:[AppModule]}).compile();
  const app=configureApp(module.createNestApplication({logger:false}),{origins:[origin],logRequest:()=>{}});
  let frontend:ChildProcess|undefined; const browser=await chromium.launch({headless:true,executablePath:process.env.COMPONENT_CHROMIUM_PATH,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try {
    await app.listen(apiPort,'127.0.0.1');const db=app.get(Database);
    // Match the actual V32 runtime without replacing any prior knowledge release.
    for(const entry of [...RUNTIME_RELEASE.releases,{version:RUNTIME_RELEASE.version,checksum:knowledgeChecksum(RUNTIME_RELEASE),file:''}]){
      const payload=entry.file?JSON.parse(readFileSync(resolve('src/circuit-advisory/data',entry.file),'utf8')):RUNTIME_RELEASE;
      expect(knowledgeChecksum(payload)).toBe(entry.checksum);
      await db.$executeRaw`INSERT INTO labassist_student.wiring_knowledge_releases(version,checksum,payload) VALUES(${entry.version},${entry.checksum},${JSON.stringify(payload)}::jsonb) ON CONFLICT(version) DO NOTHING`;
      const [stored]=await db.$queryRaw<{checksum:string;payload:unknown}[]>`SELECT checksum,payload FROM labassist_student.wiring_knowledge_releases WHERE version=${entry.version}`;
      expect(stored?.checksum).toBe(entry.checksum);expect(knowledgeChecksum(stored!.payload)).toBe(entry.checksum);
    }
    process.env.WIRING_RUNTIME_STRICT='1';
    await db.$executeRaw`INSERT INTO labassist_student.catalog_categories(id,name_en,name_ar,sort_order) SELECT 'parts','Parts','Parts',COALESCE(MAX(sort_order),0)+1 FROM labassist_student.catalog_categories ON CONFLICT(id) DO NOTHING`;
    let head=await db.$queryRaw<{id:string}[]>`SELECT id FROM labassist_student.accounts WHERE role='DEPARTMENT_HEAD' AND status='ACTIVE' LIMIT 1`;
    if(!head.length){const hash=await argon2.hash(randomUUID());head=await db.$queryRaw<{id:string}[]>`INSERT INTO labassist_student.accounts(role,full_name,email,employee_number,status,password_hash,activated_at) VALUES('DEPARTMENT_HEAD','UI test head','generation-ui-head@najah.edu','0','ACTIVE',${hash},now()) RETURNING id`;}
    const number=String(Math.floor(10000000+Math.random()*89999999)),password=`Test-${randomUUID()}`,hash=await argon2.hash(password);
    const student=await db.$queryRaw<{id:string}[]>`INSERT INTO labassist_student.accounts(role,full_name,university_number,email,status,password_hash,activated_at,created_by) VALUES('STUDENT','Generation UI student',${number},${'s'+number+'@stu.najah.edu'},'ACTIVE',${hash},now(),${head[0]!.id}::uuid) RETURNING id`;
    const peerNumber=String(Math.floor(10000000+Math.random()*89999999));
    const peer=await db.$queryRaw<{id:string}[]>`INSERT INTO labassist_student.accounts(role,full_name,university_number,email,status,password_hash,activated_at,created_by) VALUES('STUDENT','Generation UI peer',${peerNumber},${'s'+peerNumber+'@stu.najah.edu'},'ACTIVE',${hash},now(),${head[0]!.id}::uuid) RETURNING id`;
    const supervisor=await db.$queryRaw<{id:string}[]>`INSERT INTO labassist_student.accounts(role,full_name,email,employee_number,status,password_hash,activated_at,created_by) SELECT 'SUPERVISOR','Generation UI supervisor',${'generation-'+randomUUID()+'@najah.edu'},n::text,'ACTIVE',${hash},now(),${head[0]!.id}::uuid FROM generate_series(1000,9999) n WHERE NOT EXISTS(SELECT 1 FROM labassist_student.accounts WHERE employee_number=n::text) LIMIT 1 RETURNING id`;
    const term=await db.$queryRaw<{id:string}[]>`INSERT INTO labassist_student.academic_terms(name,starts_on,ends_on) VALUES(${'Generation '+randomUUID()},current_date-3,current_date+30) RETURNING id`;
    await db.$executeRaw`INSERT INTO labassist_student.term_workshop_capacity(term_id) VALUES(${term[0]!.id}::uuid)`;
    await db.$transaction(async tx=>{
      for(const member of [student[0]!,peer[0]!]) await tx.$executeRaw`INSERT INTO labassist_student.student_enrollments(student_id,term_id) VALUES(${member.id}::uuid,${term[0]!.id}::uuid)`;
      const project=await tx.$queryRaw<{id:string}[]>`INSERT INTO labassist_student.projects(term_id,name,formed_by) VALUES(${term[0]!.id}::uuid,'Generation UI project',${head[0]!.id}::uuid) RETURNING id`;
      await tx.$executeRaw`INSERT INTO labassist_student.project_supervisors(project_id,supervisor_id) VALUES(${project[0]!.id}::uuid,${supervisor[0]!.id}::uuid)`;
      for(const member of [student[0]!,peer[0]!]) await tx.$executeRaw`INSERT INTO labassist_student.project_students(project_id,term_id,student_id,supervisor_id) VALUES(${project[0]!.id}::uuid,${term[0]!.id}::uuid,${member.id}::uuid,${supervisor[0]!.id}::uuid)`;
    });
    if(process.env.GENERATION_ACCEPTANCE_ACCOUNT_FILE) writeFileSync(process.env.GENERATION_ACCEPTANCE_ACCOUNT_FILE,JSON.stringify({student:`s${number}@stu.najah.edu`,peer:`s${peerNumber}@stu.najah.edu`,password,database:new URL(process.env.DATABASE_URL!).pathname.slice(1)},null,2),{mode:0o600});
    const login=await fetch(`${api}/v1/auth/login`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({role:'STUDENT',identifier:`s${number}@stu.najah.edu`,password})});
    if(!login.ok) throw new Error(`Student login failed: ${login.status}`);const session=await login.json() as {refreshToken:string};
    const name=`Maker X${randomUUID().replace(/-/g,'')}`;
    // Controlled fixture evidence: two distinct images and a page that documents SIG.
    const images=['lm393-pinout-page5.png','lm393-pdip-mechanical-page14.png'].map(file=>{const bytes=readFileSync(resolve('../../docs/sprint6-offline-evidence',file));return {url:`https://example.test/${file}`,mimeType:'image/png',data:bytes.toString('base64'),sha256:createHash('sha256').update(bytes).digest('hex'),tier:'manufacturer'};});
    jest.spyOn(sources,'findEvidence').mockResolvedValue({documents:[],pages:[{url:'https://example.test/product',title:'Fixture source',text:`${name}: SIG signal output`,tier:'manufacturer'}],images} as any);
    jest.spyOn(pdf,'extractPdfSections').mockResolvedValue([]);
    const raw=JSON.parse(readFileSync(resolve('test/fixtures/compact-rich-geometry.json'),'utf8').replace(/^\uFEFF/,''));
    raw.revision='unmarked';
    raw.parts[0].cutouts=[...(raw.parts[0].cutouts??[]),{kind:'hole',shape:'cylinder',diameter:1,position:[-18,0,0]}];
    const sigHole=raw.parts[0].cutouts.length-1;
    raw.pins=[{id:'sig',name:'SIG',kind:'digital',function:'Signal',source:0}];
    raw.buildPlan=[{builder:'pcb',part:0},{builder:'chip',part:1},{builder:'lead',part:2},{builder:'smd',part:3,count:3,step:[3,0,0]},{builder:'femaleHeader',part:4}];
    const assessment={identity:'MATCH',shape:'Compared',inventory:'Compared',placement:'Compared',connectors:'Compared',materials:'Compared',markings:'Compared',uncertainty:'Controlled fixture only'};
    const needs={...assessment,verdict:'NEEDS_CORRECTION',issues:[{severity:'major',description:'Missing resistor',evidence:'REFERENCE 1'}],corrections:[{action:'add',part:5,builder:'smd',valueJson:'{"type":"resistor","size":[2,0.6,1],"position":[8,1.9,-7],"color":"black"}',evidence:'REFERENCE 1'},{action:'set-plan',part:5,field:'parent',valueJson:'0',evidence:'REFERENCE 1'},{action:'set-plan',part:5,field:'anchor',valueJson:'"top"',evidence:'REFERENCE 1'},{action:'set-plan',part:5,field:'position',valueJson:'[8,0,-7]',evidence:'REFERENCE 1'}]};
    const pass={...assessment,verdict:'PASS',issues:[],corrections:[]};
    // Answer by stage: the two pin-mapping readings find no mapping evidence in this fixture.
    const reviews=[needs,pass];
    const generate=jest.fn(async(request:any)=>{const system=String(request.config?.systemInstruction??'');const photo=(file:string)=>{const sha=images.find(i=>i.url.endsWith(file))!.sha256;const m=new RegExp(`Source (\\d+): manufacturer photograph, imageSha256 ${sha}`).exec(request.contents[0].parts.map((p:any)=>p.text??'').join('\n'));return {method:'image',sourceIndex:Number(m?.[1]??-1),imageSha256:sha,region:[0.1,0.1,0.2,0.2],product:name,revision:'unmarked',view:'top',imageUp:'-z',order:'left-to-right',part:0,holes:[sigHole],labels:['SIG']};};
      const value=system.includes('which documented terminal sits at which physical contact')?{product:name,revision:'unmarked',observations:[photo('lm393-pinout-page5.png'),photo('lm393-pdip-mechanical-page14.png')]}:system.includes('Independently compare the generated screenshots')?reviews.shift():raw;return {text:JSON.stringify(value),candidates:[{finishReason:'STOP'}]};});
    jest.spyOn(ai,'createAiClient').mockReturnValue({models:{generateContent:generate}} as any);
    const front=resolve('../../frontend/student');
    frontend=spawn(process.execPath,[resolve(front,'node_modules/vite/bin/vite.js'),'dev','--host','127.0.0.1','--port',String(frontendPort),'--strictPort'],{cwd:front,env:{...process.env,VITE_API_URL:`${api}/v1`,VITE_LABASSIST_API_URL:api,VITE_AUTH_MODE:'api',VITE_LAB_E2E:'1'},stdio:'ignore'});
    let ready=false;for(let i=0;i<600;i++){try{if((await fetch(origin)).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,200));}if(!ready)throw new Error('Student frontend did not start');
    const page=await browser.newPage({viewport:{width:1280,height:900}});
    page.on('response',async response=>{if(response.url().startsWith(api+'/v1/circuits')&&response.status()>=400)console.error('Circuit API failure',response.status(),response.url(),await response.text().catch(()=>'(unreadable response)'));});
    page.on('requestfailed',request=>{if(request.url().startsWith(api+'/v1/circuits'))console.error('Circuit network failure',request.url(),request.failure()?.errorText);});
    await page.goto(`${origin}/login`);
    await page.getByLabel('University email',{exact:true}).fill(`s${number}@stu.najah.edu`);
    await page.getByLabel('Password',{exact:true}).fill(password);
    await page.getByRole('button',{name:'Log in',exact:true}).click();
    await page.getByRole('navigation',{name:'Main navigation'}).waitFor();
    // Start with an explicit saved circuit; new students no longer receive an implicit demo circuit.
    await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'My Circuits',exact:true}).click();
    await page.getByRole('button',{name:'New circuit',exact:true}).click({noWaitAfter:true});
    await page.getByLabel('Circuit name',{exact:true}).fill('Generation UI wiring fixture');
    await page.getByRole('button',{name:'Create folder',exact:true}).click({noWaitAfter:true});
    await page.getByRole('dialog').waitFor({state:'hidden'});
    const folder=page.locator('.circuit-folder-item').filter({has:page.getByRole('heading',{name:'Generation UI wiring fixture',exact:true})});
    await folder.locator('.circuit-folder-paper').first().click({noWaitAfter:true});
    await page.getByText('Generation UI wiring fixture',{exact:true}).waitFor();
    await page.getByPlaceholder('Search parts…',{exact:true}).fill('Resistor');
    await page.locator('.lab-library-item').filter({has:page.getByText('Resistor (custom value)',{exact:true})}).dblclick();
    await page.waitForFunction(()=>(globalThis as any).__labAcceptance?.data().parts.some((p:any)=>p.type==='resistor-variable'));
    {const [savedResponse]=await Promise.all([page.waitForResponse(response=>response.url()===`${api}/v1/circuits/commands`&&response.request().method()==='POST'&&response.request().postDataJSON()?.action==='save'),page.getByRole('button',{name:'Save',exact:true}).click()]);expect(savedResponse.ok()).toBe(true);await page.waitForFunction(()=>!document.querySelector('[title="Unsaved changes"]'));}
    for(let attempt=0;;attempt++){try{await page.goto(`${origin}/catalog`,{waitUntil:'domcontentloaded',timeout:90000});const browse=page.getByRole('button',{name:/^Browse [0-9]+ components/});await browse.waitFor({state:'visible'});const browseBox=await browse.boundingBox();expect(browseBox).toBeTruthy();expect(await browse.evaluate(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return !!hit&&(hit===el||el.contains(hit));})).toBe(true);await page.mouse.click(browseBox!.x+browseBox!.width/2,browseBox!.y+browseBox!.height/2);await page.getByLabel('Search components').waitFor({timeout:15000});break;}catch(error){if(attempt>=3){await page.screenshot({path:resolve("../../.local/generation-catalog-entry-failure.png")});throw new Error(`Catalog entry unavailable at ${page.url()}: ${(await page.locator("body").innerText()).slice(0,2000)}; ${String(error)}`);}}}
    await page.getByLabel('Search components').fill(name);
    // Clicking starts a background job and changes the button label immediately. Confirm the
    // POST itself instead of treating an actionability/navigation wait as proof no click occurred.
    const [jobResponse] = await Promise.all([
      page.waitForResponse(response => response.url() === `${api}/v1/catalog/generation-jobs` && response.request().method() === 'POST', {timeout:30000}),
      page.getByRole('button',{name:'Request component'}).click({timeout:20000,noWaitAfter:true}),
    ]);
    expect(jobResponse.ok()).toBe(true);
    try { // The review passed, so the dialog offers the visually verified model, not an approximate one.
    await page.getByRole('button',{name:'Add to 3D Lab',exact:true}).click({timeout:90000}); await page.waitForURL('**/lab**',{timeout:30000}); }
    catch { throw new Error(`Generation UI did not complete: ${(await page.locator('body').innerText()).slice(-3000)}`); }
    expect(generate).toHaveBeenCalledTimes(5);
    const parts=await db.$queryRaw<{key:string}[]>`SELECT key FROM labassist_student.catalog_parts WHERE name_en=${name}`;expect(parts).toHaveLength(1);
    const out=resolve('../../temp/generation-student-acceptance');mkdirSync(out,{recursive:true});await page.locator('.hardware-lab canvas').first().waitFor({timeout:30000});
    await page.screenshot({path:resolve(out,'lab-approved.png')});
    expect(await page.locator('.hardware-lab canvas').count()).toBeGreaterThan(0);
    await page.waitForFunction(()=>(globalThis as any).__labAcceptance?.data().parts.some((p:any)=>p.type.startsWith('generated-')),{},{timeout:30000});
    const initial=await page.evaluate(()=>(globalThis as any).__labAcceptance.data());
    const candidate=initial.parts.find((p:any)=>p.type.startsWith('generated-'));
    expect(candidate).toBeTruthy();
    expect(initial.parts.filter((p:any)=>p.type.startsWith('generated-'))).toHaveLength(1);
    const box=await page.locator('.hardware-lab canvas').first().boundingBox(); if(!box) throw new Error('Lab canvas has no bounds');
    const center=await page.evaluate(id=>(globalThis as any).__labAcceptance.center(id),candidate.id);
    // Automatic placement can put the part partly under another one: grab an uncovered point.
    let moved=false;
    for(const [dx,dy] of [[0,0],[12,2],[16,6],[8,8],[20,0],[-12,-4]]){
      await page.mouse.move(box.x+center.x+dx,box.y+center.y+dy); await page.mouse.down(); await page.mouse.move(box.x+center.x+dx+100,box.y+center.y+dy+45,{steps:10}); await page.mouse.up();
      moved=await page.waitForFunction(([id,x,z])=>{const p=(globalThis as any).__labAcceptance.data().parts.find((item:any)=>item.id===id);return p && (p.x!==x || p.z!==z);},[candidate.id,candidate.x,candidate.z],{timeout:3000}).then(()=>true,()=>false);
      if(moved)break;
    }
    expect(moved).toBe(true);
    await page.getByTitle('Rotate selected component 90° · تدوير القطعة المحددة',{exact:true}).click();
    await page.waitForFunction(id=>(globalThis as any).__labAcceptance.data().parts.find((p:any)=>p.id===id)?.rot===1,candidate.id);
    const scene=await page.evaluate(()=>(globalThis as any).__labAcceptance.data());
    const existing=scene.parts.find((p:any)=>p.type==='resistor-variable'); expect(existing).toBeTruthy();
    expect(await page.getByLabel('Wire type').count()).toBe(0); // The Lab has one wire tool; color is organizational only.
    const points=await page.evaluate(([a,b])=>[(globalThis as any).__labAcceptance.pin({partId:a,pin:0}),(globalThis as any).__labAcceptance.pin({partId:b,pin:0})],[candidate.id,existing.id]);
    await page.mouse.move(box.x+points[0].x,box.y+points[0].y); await page.mouse.down(); await page.mouse.move(box.x+points[1].x,box.y+points[1].y,{steps:12}); await page.mouse.up();
    await page.waitForFunction(count=>(globalThis as any).__labAcceptance.data().wires.length===count+1,initial.wires.length,{timeout:10000});
    expect((await page.evaluate(()=>(globalThis as any).__labAcceptance.wireGaps())).flat().every((n:number)=>n<0.0001)).toBe(true);
    const wired=await page.evaluate(id=>(globalThis as any).__labAcceptance.data().parts.find((p:any)=>p.id===id),candidate.id);
    const movedCenter=await page.evaluate(id=>(globalThis as any).__labAcceptance.center(id),candidate.id);
    await page.mouse.move(box.x+movedCenter.x,box.y+movedCenter.y);await page.mouse.down();await page.mouse.move(box.x+movedCenter.x+60,box.y+movedCenter.y+35,{steps:10});await page.mouse.up();
    await page.waitForFunction(([id,x,z])=>{const p=(globalThis as any).__labAcceptance.data().parts.find((item:any)=>item.id===id);return p&&(p.x!==x||p.z!==z);},[candidate.id,wired.x,wired.z]);
    await page.getByTitle('Rotate selected component 90° · تدوير القطعة المحددة',{exact:true}).click();
    await page.waitForFunction(id=>(globalThis as any).__labAcceptance.data().parts.find((p:any)=>p.id===id)?.rot===2,candidate.id);
    await page.waitForTimeout(250);
    expect((await page.evaluate(()=>(globalThis as any).__labAcceptance.wireGaps())).flat().every((n:number)=>n<0.0001)).toBe(true);
    {const [savedResponse]=await Promise.all([page.waitForResponse(response=>response.url()===`${api}/v1/circuits/commands`&&response.request().method()==='POST'&&response.request().postDataJSON()?.action==='save'),page.getByRole('button',{name:'Save',exact:true}).click()]);expect(savedResponse.ok()).toBe(true);await page.waitForFunction(()=>!document.querySelector('[title="Unsaved changes"]'));}
    const savedCircuitId=new URL(page.url()).searchParams.get("circuit");
    expect(savedCircuitId).toBeTruthy();
    await page.goto(`${origin}/lab?circuit=${savedCircuitId}`);
    try { await page.waitForFunction(count=>(globalThis as any).__labAcceptance?.data().wires.length===count+1,initial.wires.length,{timeout:30000}); }
    catch { const state=await page.evaluate(()=>{const p=JSON.parse((globalThis as any).localStorage.getItem('hardwaremate.lab.project.v1')||'null');return {saved:p?.circuits?.map((c:any)=>({parts:c.data.parts.length,wires:c.data.wires.length})),current:(globalThis as any).__labAcceptance?.data()};}); throw new Error(`Reopen failed: ${JSON.stringify(state)}; ${(await page.locator('body').innerText()).slice(-1200)}`); }
    expect((await page.evaluate(()=>(globalThis as any).__labAcceptance.wireGaps())).flat().every((n:number)=>n<0.0001)).toBe(true);
    await page.screenshot({path:resolve(out,'lab-wired-reopened.png')});
    const notices=await db.$queryRaw<{count:bigint}[]>`SELECT count(*)::bigint AS count FROM labassist_student.notification_inbox i JOIN labassist_student.notification_events e ON e.id=i.event_id JOIN labassist_student.component_generation_jobs j ON j.id=e.component_generation_job_id WHERE i.recipient_id=${student[0]!.id}::uuid AND j.result_key=${parts[0]!.key}`;
    expect(Number(notices[0]!.count)).toBe(1);
    const peerLogin=await fetch(`${api}/v1/auth/login`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({role:'STUDENT',identifier:`s${peerNumber}@stu.najah.edu`,password})});
    expect(peerLogin.ok).toBe(true);const peerSession=await peerLogin.json() as {accessToken:string};
    const request=await fetch(`${api}/v1/catalog/generation-jobs`,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${peerSession.accessToken}`},body:JSON.stringify({name})});
    expect(request.ok).toBe(true);const {jobId}=await request.json() as {jobId:string};
    let reused:any;for(let i=0;i<100;i++){const response=await fetch(`${api}/v1/catalog/generation-jobs/${jobId}`,{headers:{authorization:`Bearer ${peerSession.accessToken}`}});reused=await response.json();if(reused.state==='COMPLETED')break;await new Promise(r=>setTimeout(r,100));}
    expect(reused).toMatchObject({state:'COMPLETED',key:parts[0]!.key,generated:false});expect(generate).toHaveBeenCalledTimes(5);
  } catch(error) {
    const failedPage=browser.contexts().flatMap(c=>c.pages()).at(-1);
    if(failedPage){await failedPage.screenshot({path:resolve('../../.local/generation-ui-failure.png'),timeout:10000}).catch(()=>{});console.error('Generation UI failure page: '+failedPage.url()+' '+await failedPage.locator('body').innerText({timeout:10000}).catch(()=>'(page unresponsive)'));}
    throw error;
  } finally {if(oldStrict===undefined)delete process.env.WIRING_RUNTIME_STRICT;else process.env.WIRING_RUNTIME_STRICT=oldStrict;frontend?.kill();await browser.close();await app.close();jest.restoreAllMocks();if(oldKey===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=oldKey;if(oldMailKey===undefined)delete process.env.MAIL_ENCRYPTION_KEY;else process.env.MAIL_ENCRYPTION_KEY=oldMailKey;}
},420000);
