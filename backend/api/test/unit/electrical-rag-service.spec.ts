import { ElectricalRag } from '../../src/circuit-advisory/rag/engine';
import { assistance, needsAdditionalEvidence, sourceCandidates } from '../../src/circuit-advisory/rag/service';
const query = jest.fn();
jest.mock('pg', () => ({Pool:jest.fn().mockImplementation(()=>({query:(...args:unknown[])=>query(...args)}))}));
const q = {component:'lm35',variant:'ti-lm35-basic',topic:'supply' as const};
const options = {allowOnline:false,allowOpenAI:false,language:'en' as const,actor:'isolated-test'};
let original:NodeJS.ProcessEnv;
beforeEach(()=>{original={...process.env}; delete process.env.RAG_DATABASE_URL; delete process.env.OPENAI_API_KEY; query.mockReset();});
afterEach(()=>{process.env=original; jest.restoreAllMocks();});
it('keeps approved local information available without any RAG database',async()=>{
  const result=await assistance(q,options);
  expect(result.local.component.id).toBe('lm35');
  expect(result.local.facts.length).toBeGreaterThan(0);
  expect(result.retrieval.status).toBe('needs_information');
  expect(result.openAI).toBe('not_requested');
  expect(query).not.toHaveBeenCalled();
});
it('falls back to approved local guidance when the retrieval database fails',async()=>{
  process.env.RAG_DATABASE_URL='postgresql://test.invalid/isolated';
  jest.spyOn(ElectricalRag.prototype,'retrieve').mockRejectedValue(Error('database offline'));
  const result=await assistance(q,options);
  expect(result.local.component.id).toBe('lm35');
  expect(result.retrieval.passages).toEqual([]);
  expect(result.retrieval.limitations.join(' ')).toContain('deterministic validation continue');
});
it('preserves cancellation instead of returning a late fallback',async()=>{
  process.env.RAG_DATABASE_URL='postgresql://test.invalid/isolated';
  const controller=new AbortController(); controller.abort();
  jest.spyOn(ElectricalRag.prototype,'retrieve').mockRejectedValue(Error('aborted'));
  await expect(assistance(q,options,controller.signal)).rejects.toThrow('aborted');
});
it('returns cached candidate records as a flat list without calling OpenAI',async()=>{
  process.env.RAG_DATABASE_URL='postgresql://test.invalid/isolated';
  process.env.OPENAI_API_KEY='fake-unit-test-value';
  jest.spyOn(ElectricalRag.prototype,'retrieve').mockResolvedValue({status:'evidence_found',passages:[{id:'p'}],semantic:'available',cache:'hit',online:'not_requested',authoritativeRulesChanged:false,limitations:[]} as any);
  query.mockResolvedValue({rows:[{payload:[{id:'candidate-1'},{id:'candidate-2'}]}]});
  const result=await assistance(q,{...options,allowOpenAI:true});
  expect(result.openAI).toBe('cached');
  expect(result.candidates).toEqual([{id:'candidate-1'},{id:'candidate-2'}]);
  expect(query).toHaveBeenCalledTimes(1);
});
it('rejects unknown components rather than substituting a known component',async()=>{
  await expect(assistance({...q,component:'not-a-component'},options)).rejects.toThrow('Unknown component');
});

it('requests additional evidence for a missing quantity even when related passages exist',()=>{
 const r={passages:[{text:'Supply voltage 5 V.'}]} as any;
 expect(needsAdditionalEvidence({...q,quantities:['stall_current']},r)).toBe(true);
 expect(needsAdditionalEvidence({...q,quantities:['operating_supply_voltage']},r)).toBe(false);
 expect(needsAdditionalEvidence({...q,quantities:['startup_current']},{passages:[]} as any)).toBe(true);
});
it('does not treat a related current quantity as a documented stall-current value',()=>{
 expect(needsAdditionalEvidence({...q,quantities:['stall_current']},{passages:[{text:'Current consumption 15 mA.'}]} as any)).toBe(true);
});

it('uses the acquired exact-variant source before generic original references',()=>{
 const sources=sourceCandidates('mg995','soldered109042-mg995');
 expect(sources[0].url).toBe('https://mm.digikey.com/Volume0/opasdata/d220001/medias/docus/8913/109042.pdf');
 expect(sources.some(s=>s.url.includes('lm35'))).toBe(false);
 expect(sourceCandidates('not-in-catalog')).toEqual([]);
});

it('does not substitute chip, non-plus or another board evidence for a selected virtual variant',async()=>{
 const {selectEvidenceIdentity}=await import('../../src/circuit-advisory/rag/hybrid');
 for(const [component,selected,foreign] of [['nrf24l01','nordic-nrf24l01plus-v1','nordic-nrf24l01-nonplus-v2'],['raspberry-pi-4','pi3bplus','pi4-release1.1'],['esp8266-module','esp01-module','esp8266ex-chip'],['xl4015','converter-module','xl4015-chip']]){
 const r=selectEvidenceIdentity(component!,selected!,[{component:component!,variant:foreign!,revision:'foreign-revision'}]);expect(r.variant).toBe(selected);expect(r.revision).toBeUndefined();expect(r.referenceOnly).toBe(false);
 }
});

it('retains the complete local review if the hybrid source inventory is unavailable',async()=>{process.env.RAG_DATABASE_URL='postgresql://test.invalid/isolated';query.mockRejectedValue(Error('source index unavailable'));const {enrichElectricalReview}=await import('../../src/circuit-advisory/rag/hybrid');const review={findings:[{code:'SHORT',severity:'error'}],coverage:{unverifiedModels:[]}} as any;const result=await enrichElectricalReview({parts:[],wires:[]} as any,{} as any,review,'auto','synthetic','en');expect(result.review).toBe(review);expect(result.executionMode).toBe('local');expect(result.apiCalls).toBe(0);expect(result.limitations?.join(' ')).toContain('unavailable');});

it('does not permit an acquisition job to choose an unapproved scope or run in production',async()=>{process.env.RAG_ACQUISITION_SCOPE='approved-scope';await expect(assistance(q,{...options,technicalAcquisitionScope:'other-scope'})).rejects.toThrow('technical acquisition scope');process.env.NODE_ENV='production';await expect(assistance(q,{...options,technicalAcquisitionScope:'approved-scope'})).rejects.toThrow('technical acquisition scope');expect(query).not.toHaveBeenCalled();});

it('retains an underlying chip document as a reference rather than assigning it to a whole module',()=>{const refs=sourceCandidates('uln2003','virtual-ti-uln2003a-four-channel-v24');expect(refs.some(r=>r.url.includes('ti.com'))).toBe(true);expect(refs.filter(r=>r.url.includes('ti.com')).every(r=>r.sourceVariant!=='virtual-ti-uln2003a-four-channel-v24')).toBe(true);});
it('finds newly reviewed module sources outside the old V6 component evidence list',()=>{const refs=sourceCandidates('esp8266-module','ai-thinker-esp01s-v12');expect(refs.some(r=>r.sourceVariant==='ai-thinker-esp01s-v12'&&r.url.startsWith('https://datasheet.lcsc.com/'))).toBe(true);});

it('does not overwrite exact indexed variant metadata with a generic same-URL fallback',()=>{const sources=sourceCandidates('lm35','ti-lm35-basic');expect(sources[0]?.sourceVariant).toBe('ti-lm35-basic');expect(new Set(sources.map(s=>s.url)).size).toBe(sources.length);});
