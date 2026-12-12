const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({headless:true, executablePath:process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', args:['--use-angle=swiftshader']});
  const page = await browser.newPage({viewport:{width:600,height:500}});
  const errors=[]; const requests=[];
  page.on('pageerror', e=>errors.push(e.message)); page.on('request', request=>requests.push(request.url()));
  try {
    const source=fs.readFileSync(path.join(__dirname,'../src/lib/labViewer.generated.ts'),'utf8');
    const marker='export const labHTML = ';
    const html=JSON.parse(source.slice(source.indexOf(marker)+marker.length).replace(/;\s*$/, ''));
    await page.setContent(html.replace('<script>', `<script>
      window.__events=[]; window.__draws=0;
      window.ReactNativeWebView={postMessage:s=>window.__events.push(JSON.parse(s))};
      for(const proto of [WebGLRenderingContext.prototype,WebGL2RenderingContext.prototype]) for(const method of ['drawElements','drawArrays']) {const original=proto[method]; proto[method]=function(...args){window.__draws++; return original.apply(this,args)}}
    `));
    await page.waitForFunction(()=>window.__events.some(e=>e.type==='ready'));
    const send=async scene=>{await page.evaluate(data=>{window.__events=[];window.dispatchEvent(new MessageEvent('message',{data:JSON.stringify(data)}))},scene);await page.waitForFunction(()=>window.__events.some(e=>e.type==='rendered'));};
    const model={id:'generated-test-persisted',name:'Test sensor',category:'Sensors',w:2,d:1.4,h:.4,color:'#228855',vMax:5,draw:0,pins:[{name:'GND',kind:'ground',dir:'in'},{name:'VCC',kind:'power',dir:'in'}]};
    const nodes=[{model:model.id,x:0,z:0},{model:'arduino-uno',x:3,z:0}];
    await send({type:'scene',nodes,wires:[],generated:[model]});
    assert.deepEqual(errors,[]);
    const first=await page.evaluate(()=>window.__draws);
    await page.waitForFunction(start=>window.__draws>start, first);
    await send({type:'scene',nodes,wires:[{from:0,fromPin:0,to:1,toPin:0,color:'#e5484d'}],generated:[model]});
    const fan={...model,id:'generated-fan',name:'ventilation fan',category:'Actuators',w:4,d:4,pins:[{name:'VCC',kind:'power',dir:'in'},{name:'GND',kind:'ground',dir:'in'},{name:'PWM',kind:'pwm',dir:'io'},{name:'FG',kind:'digital',dir:'io'}]};
    await send({type:'scene',nodes:[{model:fan.id,x:0,z:0}],wires:[],generated:[fan],preview:true});
    assert.deepEqual(errors,[]); assert.deepEqual(requests,[]);
    console.log('PASS: persisted generated definition renders and wires offline without network or AI requests.');
    // Engineered definitions (geometry/pin contract v1) from the shared web fixtures.
    const fixtureSource=require('esbuild').buildSync({entryPoints:[path.join(__dirname,'../../frontend/student/src/test/fixtures/generatedComponents.ts')],bundle:true,format:'cjs',platform:'node',write:false}).outputFiles[0].text;
    const fixtureModule={exports:{}}; new Function('module','exports',fixtureSource)(fixtureModule,fixtureModule.exports);
    const {HC_SR04,NE555P,ARDUINO_NANO,DS18B20_PROBE}=fixtureModule.exports;
    const engineered=[HC_SR04,NE555P,ARDUINO_NANO,DS18B20_PROBE];
    const vcc=HC_SR04.pins.findIndex(p=>p.name==='VCC');
    const engineeredNodes=[{model:'arduino-uno',x:-3,z:0},{model:HC_SR04.id,x:2.5,z:-1.5},{model:NE555P.id,x:2.5,z:1},{model:ARDUINO_NANO.id,x:0,z:3},{model:DS18B20_PROBE.id,x:4.5,z:2.5}];
    await send({type:'scene',nodes:engineeredNodes,wires:[{from:1,fromPin:vcc,to:0,toPin:20,color:'#e5484d'},{from:3,fromPin:0,to:1,toPin:2,color:'#3e9bf0'},{from:4,fromPin:0,to:0,toPin:2,color:'#f5a524'}],generated:engineered,preview:true});
    const rendered=await page.evaluate(()=>window.__events.find(e=>e.type==='rendered'));
    assert.deepEqual(rendered,{type:'rendered',nodes:5,wires:3});
    assert.deepEqual(errors,[]); assert.deepEqual(requests,[]);
    const shots=process.env.ACCEPTANCE_SCREENSHOTS || path.join(__dirname,'../.expo/screenshots'); fs.mkdirSync(shots,{recursive:true});
    await page.waitForTimeout(300); await page.screenshot({path:path.join(shots,'generated-engineered-viewer.png')});
    console.log('PASS: engineered generated components (board, sensor, DIP, probe with undocumented leads) render and wire in the mobile viewer.');
    // Ready-made package model (real curated KiCad PDIP-8 GLB) delivered as the app does:
    // base64 in the scene message, verified and parsed inside the viewer. No network.
    const hybridSource=require('esbuild').buildSync({entryPoints:[path.join(__dirname,'../../frontend/student/src/test/fixtures/hybridComponents.ts')],bundle:true,format:'cjs',platform:'node',write:false,alias:{'@':path.join(__dirname,'../../frontend/student/src')}}).outputFiles[0].text;
    const hybridModule={exports:{}}; new Function('module','exports',hybridSource)(hybridModule,hybridModule.exports);
    const assetDir=path.join(__dirname,'../../backend/api/assets/component-models');
    const entry=JSON.parse(fs.readFileSync(path.join(assetDir,'manifest.json'),'utf8')).assets.find(a=>a.package==='PDIP-8');
    const glb=fs.readFileSync(path.join(assetDir,`${entry.sha256}.glb`)).toString('base64');
    const lm393=hybridModule.exports.hybridDefinition(entry,'generated-lm393p-hybrid-fixture',true);
    const vccPin=lm393.pins.findIndex(p=>p.name==='VCC'), gndPin=lm393.pins.findIndex(p=>p.name==='GND');
    const hybridScene={type:'scene',nodes:[{model:'arduino-uno',x:-2.5,z:0},{model:lm393.id,x:1.2,z:0,rot:1}],wires:[{from:1,fromPin:vccPin,to:0,toPin:20,color:'#e5484d'},{from:1,fromPin:gndPin,to:0,toPin:2,color:'#222222'}],generated:[lm393],preview:true};
    await send({...hybridScene,assets:{[entry.sha256]:glb}});
    assert.deepEqual(await page.evaluate(()=>window.__events.find(e=>e.type==='rendered')),{type:'rendered',nodes:2,wires:2,imported:1});
    await page.waitForTimeout(300); await page.screenshot({path:path.join(shots,'hybrid-pdip8-mobile.png')});
    // Tampered bytes are refused: the procedural model is drawn instead.
    const bad=Buffer.from(glb,'base64'); bad[300]^=0xff;
    const other={...lm393,id:'generated-lm393p-tampered',engineering:{...lm393.engineering,asset:{...lm393.engineering.asset,sha256:'e'.repeat(64),uri:`/v1/catalog/assets/${'e'.repeat(64)}.glb`}}};
    await send({type:'scene',nodes:[{model:other.id,x:0,z:0}],wires:[],generated:[other],assets:{['e'.repeat(64)]:bad.toString('base64')}});
    assert.deepEqual(await page.evaluate(()=>window.__events.find(e=>e.type==='rendered')),{type:'rendered',nodes:1,wires:0});
    assert.deepEqual(errors,[]); assert.deepEqual(requests,[]);
    console.log('PASS: verified package model (PDIP-8) renders with wires in the mobile viewer; tampered bytes fall back to the procedural model.');
    if(process.env.ACCEPTANCE_DEFINITION){
      const actual=JSON.parse(fs.readFileSync(process.env.ACCEPTANCE_DEFINITION,'utf8'));
      const actualAsset=actual.engineering?.asset?.sha256;
      const actualAssets=actualAsset?{[actualAsset]:fs.readFileSync(path.join(assetDir,`${actualAsset}.glb`)).toString('base64')}:{};
      await send({type:'scene',nodes:[{model:'arduino-uno',x:-2.5,z:0},{model:actual.id,x:1.2,z:0}],wires:[{from:1,fromPin:0,to:0,toPin:20,color:'#e5484d'}].filter(()=>actual.pins.length>0),generated:[actual],assets:actualAssets,preview:true});
      if(actualAsset) assert.equal((await page.evaluate(()=>window.__events.find(e=>e.type==='rendered'))).imported,1);
      await page.waitForTimeout(300);
      await page.screenshot({path:path.join(shots,'actual-generated-mobile.png')});
      assert.deepEqual(errors,[]); assert.deepEqual(requests,[]);
      console.log('PASS: supplied persisted definition renders offline in the mobile viewer.');
    }
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
