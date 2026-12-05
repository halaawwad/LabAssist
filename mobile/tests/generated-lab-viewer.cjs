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
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
