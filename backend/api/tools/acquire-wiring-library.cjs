// Fetch known candidates into ignored local storage. Never executes external content.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const manifest=require('../src/circuit-advisory/data/wiring-acquisition-manifest.json');
(async()=>{if(!process.argv.includes('--fetch'))throw Error('Use --fetch for the reviewed candidate manifest');
 const root=path.resolve(__dirname,'../../..'),dir=path.join(root,'.local/wiring-acquisition');fs.mkdirSync(dir,{recursive:true});
 const result=[];let n=0;await Promise.all(Array.from({length:4},async()=>{while(n<manifest.sources.length){const s=manifest.sources[n++];try{
 const u=new URL(s.url);if(u.protocol!=='https:'||!['cdn.sparkfun.com','www.kingbrightusa.com','www.espressif.com','www.winsen-sensor.com','learn.adafruit.com','learn.sparkfun.com','raw.githubusercontent.com','docs.arduino.cc','www.ti.com'].includes(u.hostname))throw Error('Unapproved source host');
 const response=await fetch(s.url,{signal:AbortSignal.timeout(20000)});if(!response.ok)throw Error('HTTP '+response.status);
 const body=Buffer.from(await response.arrayBuffer());if(body.length>15e6)throw Error('Source exceeds size limit');
 if(u.pathname.endsWith('.pdf')&&body.subarray(0,4).toString()!=='%PDF')throw Error('Not PDF content');
 const digest=crypto.createHash('sha256').update(body).digest('hex');fs.writeFileSync(path.join(dir,s.id),body);
 result.push({...s,status:'fetched-unreviewed',sha256:digest,bytes:body.length,retrievedAt:new Date().toISOString()});
 }catch(e){result.push({...s,status:'unavailable',reason:e.message});}}}));
 result.sort((a,b)=>a.id.localeCompare(b.id));fs.writeFileSync(path.join(root,'docs/acceptance/wiring-acquisition-audit.json'),JSON.stringify({policy:manifest.policy,sources:result},null,2)+'\n');
 console.log(JSON.stringify(result.map(s=>({id:s.id,status:s.status,bytes:s.bytes,reason:s.reason}))));
})().catch(e=>{console.error(e.message);process.exitCode=1});
