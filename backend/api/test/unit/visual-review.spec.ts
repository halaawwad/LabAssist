import { applyCorrections, candidateHash, reviewLoop, validateVisualReport, verifyVisualCandidate, type VisualReport } from '../../src/generated-catalog/visual-review';
import type { CandidateViews } from '../../src/generated-catalog/candidate-renderer';

const assessment = {identity:'MATCH',shape:'Compared',inventory:'Compared',placement:'Compared',connectors:'Compared',materials:'Compared',markings:'Compared',uncertainty:'None'};
const issue = {severity:'major' as const,description:'Wrong board color',evidence:'REFERENCE 1'};
const correction = {action:'set' as const,part:0,field:'color',valueJson:'"blue"',evidence:'REFERENCE 1'};
const pass: VisualReport = {...assessment,verdict:'PASS',issues:[],corrections:[]};
const needs: VisualReport = {...assessment,verdict:'NEEDS_CORRECTION',issues:[issue],corrections:[correction]};
const images = {} as CandidateViews;
const initial = {parts:[{type:'pcb',color:'green'}],buildPlan:[{builder:'pcb',part:0}]};

describe('independent visual review and corrections', () => {
  it('keeps the candidate hash stable when JSON object keys are reordered',()=>{
    expect(candidateHash({a:1,b:{x:2,y:3}})).toBe(candidateHash({b:{y:3,x:2},a:1}));
    expect(candidateHash({a:1,b:2})).not.toBe(candidateHash({a:2,b:1}));
  });
  it('rerenders the changed candidate before a second verification', async () => {
    const render = jest.fn(async (_candidate: typeof initial) => images);
    const verify = jest.fn().mockResolvedValueOnce(needs).mockResolvedValueOnce(pass);
    const result = await reviewLoop({initial,normalize:raw=>raw as typeof initial,render,verify,maxCorrections:3});
    expect(render).toHaveBeenCalledTimes(2);
    expect(render.mock.calls[1]![0].parts[0]!.color).toBe('blue');
    expect(result.reports).toHaveLength(2);
    expect(initial.parts[0]!.color).toBe('green');
  });
  it('rejects a pass with a major issue', () => {
    expect(validateVisualReport({...pass,issues:[issue]})).toBeNull();
  });
  it('stops on repeated corrections and on exhausted budget', async () => {
    const common = {initial,normalize:(raw:unknown)=>raw,render:async()=>images,verify:async()=>needs};
    await expect(reviewLoop({...common,maxCorrections:3})).rejects.toThrow('did not change');
    await expect(reviewLoop({...common,maxCorrections:0})).rejects.toThrow('budget exhausted');
  });
  it('counts corrections completed before worker recovery against the same limit', async () => {
    // The saved review is reused with the candidate it judged; its corrections are recomputed, not re-requested.
    let reviews=0;
    await expect(reviewLoop({initial,history:[{raw:initial,report:needs}],normalize:(raw:unknown)=>raw,render:async()=>images,verify:async()=>{reviews++;return needs;},maxCorrections:1})).rejects.toThrow('budget exhausted');
    expect(reviews).toBe(1);
  });
  it('rejects unsupported edits and unsafe removals', () => {
    expect(()=>applyCorrections(initial,[{...correction,field:'__proto__'}])).toThrow();
    expect(()=>applyCorrections({...initial,buildPlan:[{builder:'pcb',part:0,parent:0}]},[{action:'remove',part:0,evidence:'REFERENCE 1'}])).toThrow();
  });
  it('changes an operation template and rotation while preserving unrelated parts', () => {
    const raw={parts:[{type:'pcb'},{type:'ic',size:[4,2,4]}],buildPlan:[{builder:'pcb',part:0},{builder:'chip',part:1,parent:0}]};
    const updated=applyCorrections(raw,[{action:'set-plan',part:1,field:'template',valueJson:'"soic"',evidence:'REFERENCE 1'},{action:'set-plan',part:1,field:'parameters',valueJson:'{"pinCount":8,"pitchMm":0.5}',evidence:'REFERENCE 1'},{action:'set-plan',part:1,field:'rotation',valueJson:'[0,90,0]',evidence:'REFERENCE 1'}]);
    expect(updated.buildPlan[1]).toMatchObject({template:'soic',parameters:{pinCount:8,pitchMm:0.5},rotation:[0,90,0],parent:0});
    expect(raw.buildPlan[1]).not.toHaveProperty('template');
  });
  it('removes a leaf while preserving and reindexing parent relationships', () => {
    const raw={parts:[{type:'pcb'},{type:'ic'},{type:'resistor'},{type:'other'}],buildPlan:[{builder:'pcb',part:0},{builder:'chip',part:1,parent:0},{builder:'smd',part:2,parent:0},{builder:'box',part:3,parent:2}]};
    const updated=applyCorrections(raw,[{action:'remove',part:1,evidence:'REFERENCE 1'}]);
    expect(updated.buildPlan).toEqual([{builder:'pcb',part:0},{builder:'smd',part:1,parent:0},{builder:'box',part:2,parent:1}]);
    expect(()=>applyCorrections(raw,[{action:'remove',part:2,evidence:'REFERENCE 1'}])).toThrow('parent with children');
  });
  it('does not approve insufficient evidence', async () => {
    await expect(reviewLoop({initial,normalize:raw=>raw,render:async()=>images,verify:async()=>({...pass,verdict:'INSUFFICIENT_EVIDENCE'}),maxCorrections:3})).rejects.toThrow('insufficient evidence');
  });
  it('sends labelled original and rendered images in a separate structured request', async () => {
    const generateContent = jest.fn(async (_request: unknown) => ({text:JSON.stringify(pass),candidates:[{finishReason:'STOP'}]}));
    const views = Object.fromEntries(['top','bottom','front','rear','left','right','perspective'].map(v=>[v,'YWJj'])) as CandidateViews;
    await verifyVisualCandidate({name:'Fixture',raw:initial,evidence:{documents:[],images:[{url:'https://example.test/photo',mimeType:'image/png',data:'ZGVm'}]},views,client:{models:{generateContent}} as any,model:'gemini-2.5-flash',apiKey:'test',timeoutMs:5000});
    const call = generateContent.mock.calls[0]![0] as any;
    expect(JSON.stringify(call.contents)).toContain('REFERENCE 1');
    expect(JSON.stringify(call.contents)).toContain('GENERATED MODEL, perspective view');
    expect(JSON.stringify(call.contents)).toContain('ZGVm');
    expect(JSON.stringify(call.contents)).toContain('YWJj');
  });
  it('records the raw review and a specific rejection without accepting invalid evidence', async () => {
    const trace=jest.fn();
    const invalid={...needs,issues:[{...issue,evidence:'REFERENCE 9'}]};
    const generateContent=jest.fn(async()=>({text:JSON.stringify(invalid),candidates:[{finishReason:'STOP'}]}));
    const views=Object.fromEntries(['top','bottom','front','rear','left','right','perspective'].map(v=>[v,'YWJj'])) as CandidateViews;
    await expect(verifyVisualCandidate({name:'Fixture',raw:initial,evidence:{documents:[],images:[{url:'https://example.test/photo',mimeType:'image/png',data:'ZGVm'}]},views,client:{models:{generateContent}} as any,model:'gemini-2.5-flash',apiKey:'test',timeoutMs:5000,trace})).rejects.toThrow();
    expect(trace).toHaveBeenCalledWith('response',expect.objectContaining({raw:JSON.stringify(invalid),finishReason:'STOP'}));
    expect(trace).toHaveBeenCalledWith('validation',expect.objectContaining({rejected:['Visual verification contains a missing or out-of-range evidence reference']}));
  });
});
it('permits visual contact geometry correction but rejects electrical changes',()=>{
 const raw={parts:[{type:'body',size:[10,2,10]}],buildPlan:[{builder:'body',part:0}],pins:[{name:'P',kind:'power',function:'supply',source:0}]};
 const physical=applyCorrections(raw,[{action:'set-pin',part:0,field:'position',valueJson:'[1,2,3]',evidence:'REFERENCE 1'}]);
 expect(physical.pins[0].position).toEqual([1,2,3]);
 expect(()=>applyCorrections(raw,[{action:'set-pin',part:0,field:'function',valueJson:'"ground"',evidence:'REFERENCE 1'}])).toThrow('Unsupported terminal correction');
});
it('requires an exact named documentary excerpt for electrical function corrections',()=>{
 const raw={parts:[{type:'body',size:[2,2,2]}],buildPlan:[{builder:'body',part:0}],pins:[{id:'stable-v',name:'V',source:0,function:'unknown'}]};
 const correction:any={action:'set-pin-evidence',part:0,terminalId:'stable-v',field:'function',valueJson:'"supply input"',documentSource:0,quote:'V is the supply input',evidence:'REFERENCE 1'};
 const result=applyCorrections(raw,[correction],{0:'V is the supply input for this device.'});expect(result.pins[0].function).toBe('supply input');
 expect(()=>applyCorrections(raw,[correction],{0:'V is ground'})).toThrow('not supported');
 expect(()=>applyCorrections(raw,[{...correction,terminalId:'wrong'}],{0:'V is the supply input'})).toThrow('Unsupported');
});

it('reclassifies visual hardware without corrupting documented terminal associations',()=>{
 const raw:any={parts:[{type:'pcb'},{type:'maleHeader'},{type:'chip'}],buildPlan:[{builder:'pcb',part:0},{builder:'maleHeader',part:1,parent:0},{builder:'chip',part:2,parent:0}],pins:[{id:'t',part:2}],visualInventory:[{category:'ic-package',part:2}]};
 const corrected=applyCorrections(raw,[{action:'remove',part:1,evidence:'REFERENCE 1'},{action:'set',part:0,field:'cutouts',valueJson:'[{"kind":"hole","shape":"cylinder","position":[0,0,0],"diameter":1}]',evidence:'REFERENCE 1'},{action:'set-markings',part:0,valueJson:'[{"text":"V","position":[1,1,1]}]',evidence:'REFERENCE 1'}]);
 expect(corrected.pins[0].part).toBe(1);expect(corrected.visualInventory[0].part).toBe(1);expect(corrected.markings[0].text).toBe('V');expect(raw.parts).toHaveLength(3);
 expect(()=>applyCorrections(raw,[{action:'remove',part:2,evidence:'REFERENCE 1'}])).toThrow('referenced by an electrical terminal');
});
