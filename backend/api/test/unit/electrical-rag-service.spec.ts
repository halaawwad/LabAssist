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

// State-machine regressions use controlled provider/index responses; no external requests.
const retrieved=()=>({status:'evidence_found',passages:[{id:'chunk',documentId:'doc',component:'lm35',variant:'ti-lm35-basic',revision:'r1',page:1,text:'Recommended operating conditions: VS 4 V to 30 V at 25 C.'}],semantic:'completed',cache:'miss',online:'not_requested',authoritativeRulesChanged:false,limitations:[]}) as any;
function ready(){delete process.env.RAG_ALLOW_EVALUATION_SOURCES;process.env.RAG_DATABASE_URL='postgresql://test.invalid/isolated';process.env.OPENAI_API_KEY='fake-unit-test-only';query.mockResolvedValue({rows:[]});jest.spyOn(ElectricalRag.prototype,'retrieve').mockResolvedValue(retrieved());jest.spyOn(ElectricalRag.prototype,'cache').mockResolvedValue(undefined as never);}
it.each([[],[{url:'https://www.ti.com/test',status:'discovery_only_not_verified'}]].map(discoveries=>({discoveries})))('reuses online-discovery cache independently of extraction %#',async ({discoveries})=>{ready();query.mockResolvedValue({rows:[{payload:discoveries}]});const result=await assistance(q,{...options,allowOnline:true});expect((result as any).discoveries).toEqual(discoveries);expect(result.retrieval.online).toBe(discoveries.length?'completed':'unavailable');});
it('revalidates stored candidates against exact source text before reuse',async()=>{ready();const fact={component:'lm35',variant:'ti-lm35-basic',quantity:'supply_voltage',unit:'V',min:4,max:30,ratingClass:'recommended',pins:['VS'],conditions:['at 25 C'],chunkId:'chunk',quotation:retrieved().passages[0].text,limitations:['Fixture, not physical testing']};query.mockImplementation(async(sql:string)=>({rows:sql.includes('SELECT f.id')?[{id:'approved-source-candidate',status:'candidate',fact},{id:'invalid',fact:{...fact,variant:'foreign'}}]:[]}));const result=await assistance({...q,quantities:['supply_voltage']},{...options,allowOpenAI:true});expect(result.openAI).toBe('source_revalidated_candidate_reuse');expect(result.candidates).toHaveLength(1);});
it.each([{candidates:[{id:'candidate'}],relations:[]},{unavailable:true}])('keeps structured cached extraction and failure state %#',async payload=>{ready();query.mockResolvedValue({rows:[{payload}]});const result=await assistance(q,{...options,allowOpenAI:true});expect(result.openAI).toBe('unavailable' in payload?'unavailable_or_budget_limited_cached':'cached');expect(result.candidates).toEqual('candidates' in payload?payload.candidates:[]);});
it('extracts and persists candidate facts, caches the result, and never activates rules',async()=>{ready();const evidence=await import('../../src/circuit-advisory/rag/evidence');const fact={component:'lm35',variant:'ti-lm35-basic',quantity:'supply_voltage',unit:'V',min:4,max:30,ratingClass:'recommended',pins:['VS'],conditions:['at 25 C'],chunkId:'chunk',quotation:retrieved().passages[0].text,limitations:['Test fixture only']} as any;const extract=jest.spyOn(evidence.OpenAIEvidence.prototype,'extract').mockResolvedValue({candidates:[fact],relations:[],usage:{prompt_tokens:10},callId:'fake-call',rejected:0} as any);const result=await assistance(q,{...options,allowOpenAI:true});expect(extract).toHaveBeenCalledTimes(1);expect(result.openAI).toBe('completed');expect(result.candidates).toEqual([expect.objectContaining({fact,status:'candidate'})]);expect((result as any).authoritativeRulesChanged).toBe(false);expect(ElectricalRag.prototype.cache).toHaveBeenCalledWith(expect.any(String),'openai_candidates',expect.any(Array),604800);});
it.each(['API budget exhausted','private internal database error'])('preserves local guidance on extraction failure: %s',async message=>{ready();const {OpenAIEvidence}=await import('../../src/circuit-advisory/rag/evidence');jest.spyOn(OpenAIEvidence.prototype,'extract').mockRejectedValue(Error(message));const result=await assistance(q,{...options,allowOpenAI:true});expect(result.openAI).toBe('unavailable_or_budget_limited');expect((result as any).providerFailure).toBe(message.startsWith('API ')?message:'provider_processing_failed');expect(ElectricalRag.prototype.cache).toHaveBeenCalledWith(expect.any(String),'openai_failure',{unavailable:true},60);});
it('rejects unpriced model without calling the provider and propagates cancellation during extraction',async()=>{ready();process.env.RAG_OPENAI_MODEL='unpriced-test-model';const {OpenAIEvidence}=await import('../../src/circuit-advisory/rag/evidence');const extract=jest.spyOn(OpenAIEvidence.prototype,'extract');const bad=await assistance(q,{...options,allowOpenAI:true});expect(bad.openAI).toBe('unavailable_or_budget_limited');expect(extract).not.toHaveBeenCalled();delete process.env.RAG_OPENAI_MODEL;const abort=new AbortController();extract.mockImplementation(async()=>{abort.abort();throw Error('cancelled extraction')});await expect(assistance(q,{...options,allowOpenAI:true},abort.signal)).rejects.toThrow('cancelled extraction');});
it('deduplicates concurrent identical retrievals without mixing actors',async()=>{ready();let resolve:any;const pending=new Promise<any>(r=>resolve=r);const retrieve=jest.spyOn(ElectricalRag.prototype,'retrieve').mockReturnValue(pending);const a=assistance(q,options),b=assistance(q,options);resolve(retrieved());await Promise.all([a,b]);expect(retrieve).toHaveBeenCalledTimes(1);await assistance(q,{...options,actor:'another-user'});expect(retrieve).toHaveBeenCalledTimes(2);});
it('keeps online failures separate from electrical conclusions and caches bounded discovery failures',async()=>{ready();jest.spyOn(ElectricalRag.prototype,'retrieve').mockResolvedValue({...retrieved(),passages:[]});const online=await import('../../src/circuit-advisory/rag/online');jest.spyOn(online,'trustedFetch').mockRejectedValue(Error('blocked by robots'));process.env.TAVILY_API_KEY='fake-search-only';jest.spyOn(online,'technicalSearch').mockRejectedValue(Error('search unavailable'));const result=await assistance(q,{...options,allowOnline:true});expect(result.retrieval.online).toBe('unavailable');expect(result.retrieval.limitations).toEqual(expect.arrayContaining([expect.stringContaining('robots'),expect.stringContaining('search unavailable')]));expect(ElectricalRag.prototype.cache).toHaveBeenCalledWith(expect.any(String),'online_discovery',[],300);});
it('returns fetched-source provenance for review without silently assigning module identity',async()=>{ready();jest.spyOn(ElectricalRag.prototype,'retrieve').mockResolvedValue({...retrieved(),passages:[]});const online=await import('../../src/circuit-advisory/rag/online'),quality=await import('../../src/circuit-advisory/rag/source-quality');jest.spyOn(online,'trustedFetch').mockResolvedValue({body:Buffer.from('<html>test fixture only</html>'),status:200,type:'text/html'});jest.spyOn(quality,'validateSourceBody').mockReturnValue(undefined as never);const ingest=jest.spyOn(ElectricalRag.prototype,'ingest');const result=await assistance(q,{...options,allowOnline:true});expect(result.retrieval.online).toBe('completed');expect((result as any).discoveries).toEqual([expect.objectContaining({status:'fetched_needs_identity_and_licensing_review',sha256:expect.stringMatching(/^[a-f0-9]{64}$/)})]);expect(ingest).not.toHaveBeenCalled();expect((result as any).authoritativeRulesChanged).toBe(false);});

it('selects offline/local/rag/AI modes only from configured capabilities',async()=>{const {automaticHybridMode,selectEvidenceIdentity}=await import('../../src/circuit-advisory/rag/hybrid');expect(automaticHybridMode()).toBe('local');process.env.RAG_DATABASE_URL='test';expect(automaticHybridMode()).toBe('rag');process.env.OPENAI_API_KEY='fake';process.env.RAG_ACQUISITION_SCOPE='approved';delete process.env.RAG_OFFLINE;expect(automaticHybridMode()).toBe('openai');process.env.RAG_OFFLINE='1';expect(automaticHybridMode()).toBe('rag');expect(selectEvidenceIdentity('lm35',null,[])).toEqual({variant:'generic-unverified',revision:undefined,referenceOnly:true});expect(selectEvidenceIdentity('lm35',null,[{component:'lm35',variant:'selected',revision:'r1'}])).toEqual({variant:'selected',revision:'r1',referenceOnly:true});});
it('uses approved quantities locally and deduplicates identical component variants before retrieval',async()=>{ready();const {enrichElectricalReview}=await import('../../src/circuit-advisory/rag/hybrid'),service=await import('../../src/circuit-advisory/rag/service');const data={parts:[{id:'a',type:'led-red'},{id:'b',type:'led-red'}],wires:[{id:'w',from:{partId:'a',pin:0},to:{partId:'b',pin:1}}]} as any;const review={graphHash:'fixture',findings:[{code:'MODEL',partIds:['a','b']}],coverage:{unverifiedModels:[]},evidence:[],status:'needs_information'} as any;query.mockResolvedValue({rows:[{component:'led-red',variant:'test-red',revision:'r1'}]});const assist=jest.spyOn(service,'assistance').mockResolvedValue({retrieval:{passages:[]},candidates:[],openAI:'not_requested'} as any);const conditions={componentVariants:{a:'test-red',b:'test-red'}};const approved=['forward_voltage_typical','continuous_forward_current'].map(quantity=>({model:'led-red',variant:'test-red',quantity,verificationStatus:'source_reviewed_virtual_model'}));approved[0].verificationStatus='evidence_reviewed_rag_release';const local=await enrichElectricalReview(data,conditions,review,'rag','actor','en',undefined,approved);expect(assist).not.toHaveBeenCalled();expect(local.retrievals).toHaveLength(1);expect(local.retrievals[0].openAI).toBe('not_needed_approved_local_knowledge');const fetched=await enrichElectricalReview(data,conditions,review,'rag','actor','en');expect(assist).toHaveBeenCalledTimes(1);expect(fetched.apiCalls).toBe(0);expect(fetched.review.findings.filter(f=>f.code==='HYBRID_EVIDENCE')).toHaveLength(1);});
it('does not invoke paid analysis for an incomplete powered component; fully connected power permits conditional assistance',async()=>{ready();delete process.env.RAG_OFFLINE;const {enrichElectricalReview}=await import('../../src/circuit-advisory/rag/hybrid'),service=await import('../../src/circuit-advisory/rag/service');query.mockResolvedValue({rows:[]});const assist=jest.spyOn(service,'assistance').mockResolvedValue({retrieval:{passages:[]},candidates:[],openAI:'completed'} as any);const data={parts:[{id:'s',type:'sg90'},{id:'b',type:'power-source'}],wires:[{id:'w',from:{partId:'s',pin:1},to:{partId:'b',pin:0}}]} as any;const review={graphHash:'fixture',findings:[{code:'MODEL',partIds:['s']}],coverage:{unverifiedModels:[]},evidence:[],status:'needs_information'} as any;await enrichElectricalReview(data,{},review,'openai','actor','ar');expect(assist.mock.calls[0][1].allowOpenAI).toBe(false);const inventory=(await import('../../src/circuit-advisory/rag/component-registry')).default;const ground=inventory.components.find(c=>c.id==='sg90')!.parameterContract.pins.find(p=>p.catalogKind==='ground')!,power=inventory.components.find(c=>c.id==='sg90')!.parameterContract.pins.find(p=>p.catalogKind==='power')!;data.wires=[{id:'power',from:{partId:'s',pin:power.canonicalIndex},to:{partId:'b',pin:0}},{id:'ground',from:{partId:'s',pin:ground.canonicalIndex},to:{partId:'b',pin:1}}];const result=await enrichElectricalReview(data,{componentVariants:{s:'selected'}},review,'openai','actor','en',undefined,[],'approved');expect(assist.mock.calls[1][1]).toEqual(expect.objectContaining({allowOpenAI:true,technicalAcquisitionScope:'approved'}));expect(result.apiCalls).toBe(1);expect(result.authoritativeRulesChanged).toBe(false);});
it('keeps runtime-only gaps local and propagates caller cancellation',async()=>{ready();const {enrichElectricalReview}=await import('../../src/circuit-advisory/rag/hybrid');query.mockResolvedValue({rows:[]});const data={parts:[{id:'b',type:'power-source'}],wires:[]} as any,review={findings:[],coverage:{unverifiedModels:['power-source']},evidence:[],status:'needs_information'} as any;const r=await enrichElectricalReview(data,{},review,'rag','actor','en');expect(r.retrievals).toEqual([]);expect(r.knowledgeGaps[0].cannotRetrieve.join(' ')).toContain('sourceLimitsA');const abort=new AbortController();abort.abort();await expect(enrichElectricalReview(data,{},review,'rag','actor','en',abort.signal)).rejects.toThrow();});
