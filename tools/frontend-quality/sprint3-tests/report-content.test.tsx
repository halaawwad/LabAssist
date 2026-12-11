import {it,expect} from 'vitest';
import {normalizeFinalDocument,normalizePresentation} from '../../../shared/reports/report-content';
import snapshot from '../../../backend/api/shared-data/20261203143000_workspace_sync.json';
const fallback={meta:{title:'CropBot',date:'2026-12-03',supervisor:'Ashraf',students:[{name:'Noor',number:'12217844'}]},sections:[{id:'abstract',title:'Abstract',blocks:[]}]};
it('reads every existing source-backed final report without losing section text or provenance',()=>{
 const table=snapshot.tables.find(t=>t.name==='report_documents')!;
 for(const row of table.rows as any[])if(row.kind==='FINAL'){
  const value=normalizeFinalDocument<any>(row.draft_content,fallback);
  expect(value.meta.source).toEqual(row.draft_content.meta.source);
  for(const section of row.draft_content.sections)expect(value.sections.find((s:any)=>s.id===section.id).blocks.map((b:any)=>b.text).join('\n')).toContain(section.text??'');
 }
});
it('retains canonical blocks and fills only missing legacy metadata',()=>{
 const original={meta:{title:'Actual',date:'2026-12-01',supervisor:'Actual doctor',students:[{name:'Hala',number:12217669}]},sections:[{id:'intro',title:'Intro',blocks:[{kind:'paragraph',text:'Original'}]}]};
 const value=normalizeFinalDocument<any>(original,fallback);expect(value.meta).toMatchObject({title:'Actual',date:'2026-12-01',supervisor:'Actual doctor',students:[{name:'Hala',number:'12217669'}]});expect(value.sections[0].blocks).toEqual(original.sections[0].blocks);
 const legacy=normalizeFinalDocument<any>({meta:{supervisors:['A','B'],students:[{}]},sections:[{text:'Legacy text'},{id:'empty',text:''},{}]},fallback);expect(legacy.meta.supervisor).toBe('A / B');expect(legacy.meta.students).toEqual([{name:'',number:''}]);expect(legacy.sections[0].blocks[0].text).toBe('Legacy text');expect(legacy.sections[1].blocks).toEqual([]);
});
it('handles absent and malformed objects without changing the provided template',()=>{
 for(const input of [null,[],false,'invalid',undefined])expect(normalizeFinalDocument(input,fallback)).toEqual(fallback);
 expect(normalizeFinalDocument<any>({sections:[]},{meta:{},sections:[]})).toMatchObject({meta:{title:'',supervisor:'',date:'',students:[]},sections:[]});
 expect(normalizeFinalDocument<any>({},{})).toMatchObject({sections:[]});
});
it('normalizes existing presentation defaults while preserving original slide content and sources',()=>{
 const template={title:'New',slides:[],theme:'sage'};
 const make=(layout:string)=>({layout:layout??'cover',title:'',body:'',objects:[]});
 const table=snapshot.tables.find(t=>t.name==='report_documents')!;
 for(const row of table.rows as any[])if(row.kind==='PRESENTATION'){
  const value=normalizePresentation<any>(row.draft_content,template,make);expect(value.source).toEqual(row.draft_content.source);expect(value.slides.map((s:any)=>s.body)).toEqual(row.draft_content.slides.map((s:any)=>s.body));expect(value.theme).toBe('sage');
 }
 expect(normalizePresentation(null,template,make)).toEqual(template);expect(normalizePresentation<any>({}, {}, make).slides).toEqual([]);
});
