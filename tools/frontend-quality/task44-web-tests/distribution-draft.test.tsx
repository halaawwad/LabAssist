// @vitest-environment jsdom
import {act,useState} from 'react'
import {createRoot,type Root} from 'react-dom/client'
import {describe,it,expect,vi,beforeEach,afterEach} from 'vitest'
import {semesterPlan} from '../../../backend/api/src/workshop-tables/semester-plan'
import type {SemesterPlan} from '../../../frontend/workshop/src/api/workshopTables'
const api=vi.hoisted(()=>({previewPlanEdits:vi.fn(),applyPlan:vi.fn(),manualMove:vi.fn(),manualCreate:vi.fn()}))
vi.mock('../../../frontend/workshop/src/api/workshopTables',()=>({workshopTablesApi:api}))
vi.mock('../../../frontend/workshop/src/i18n/i18nContext',()=>({useI18n:()=>({language:'en'})}))
import {DistributionDraftEditor} from '../../../frontend/workshop/src/components/DistributionDraftEditor'
const initial=()=>semesterPlan([{id:'R1',shape:'RECT',capacity:1,geometry:{cx:300,cy:200,w:140,h:70},occupants:['p']}],[{id:'p',name:'Group',tableId:'R1',revision:1}],{termId:'term',capacity:1,spareGroups:0}) as unknown as SemesterPlan
let host:HTMLDivElement,root:Root,current:SemesterPlan
function Wrapper(){const [plan,setPlan]=useState(initial);current=plan;return <DistributionDraftEditor plan={plan} tables={[]} projects={[]} onChange={setPlan}/>}
async function click(name:string){await act(async()=>{[...host.querySelectorAll('button')].find(b=>b.textContent===name)!.click()})}
async function input(label:string,value:string){const e=host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(e,value);e.dispatchEvent(new Event('input',{bubbles:true}))})}
describe('one editable suggested distribution',()=>{
 beforeEach(async()=>{Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});vi.resetAllMocks();api.previewPlanEdits.mockImplementation(async p=>p);host=document.createElement('div');document.body.append(host);root=createRoot(host);await act(async()=>root.render(<Wrapper/>))})
 afterEach(async()=>{await act(async()=>root.unmount());host.remove()})
 it('changes the same draft without saving individual moves or additions',async()=>{
  await act(async()=>host.querySelector<HTMLButtonElement>('[data-table-id=R1]')!.click());await input('Draft horizontal position','10');await input('Draft vertical position','7');await click('Rotate selected table');expect(current.tables[0].geometry).toMatchObject({cx:700,cy:490,w:70,h:140});expect(current.tables[0].occupants).toEqual(['p']);await click('Add rectangular table to draft');expect(current.tables).toHaveLength(2);expect(host.querySelectorAll('.live-workshop-floor')).toHaveLength(1);expect(api.manualMove).not.toHaveBeenCalled();expect(api.manualCreate).not.toHaveBeenCalled();expect(api.applyPlan).not.toHaveBeenCalled();expect(api.previewPlanEdits).not.toHaveBeenCalled();
 })
 it('revalidates the edited draft without applying it',async()=>{
  await click('Add round table to draft');await click('Check draft and update group placement');expect(api.previewPlanEdits).toHaveBeenCalledOnce();expect(api.previewPlanEdits.mock.calls[0][0].tables).toHaveLength(2);expect(api.applyPlan).not.toHaveBeenCalled();
 })
 it('adds a full 2 by 1 metre bench and zoom never changes its dimensions',async()=>{
  await click('Add rectangular table to draft');const g={...current.tables[1].geometry};expect(g.w).toBe(140);expect(g.h).toBe(70);expect(host.querySelector('.draft-table-measurement')?.textContent).toContain('2.00 × 1.00 m');await click('Zoom in');expect(host.querySelector<HTMLElement>('.draft-zoom-surface')?.style.width).toBe('125%');expect(current.tables[1].geometry).toEqual(g);await click('Fit room');expect(host.querySelector<HTMLElement>('.draft-zoom-surface')?.style.width).toBe('100%');await click('Add rectangular table to draft');const other=current.tables[2].geometry;expect(Math.max(Math.abs(g.cx-other.cx)-(g.w+other.w)/2,Math.abs(g.cy-other.cy)-(g.h+other.h)/2)).toBeGreaterThanOrEqual(140-1e-6);expect(api.applyPlan).not.toHaveBeenCalled();
 })
 it('keeps invalid edits as an unsaved draft',async()=>{
  api.previewPlanEdits.mockRejectedValueOnce(new Error('collision'));await click('Add rectangular table to draft');await input('Draft horizontal position','0');await click('Check draft and update group placement');expect(host.textContent).toContain('Nothing was saved');expect(current.tables).toHaveLength(2);expect(api.applyPlan).not.toHaveBeenCalled();
 })
 it('resizes the selected tabletop and rotates its real dimensions without saving',async()=>{
  await click('Add rectangular table to draft');await input('Draft table length','2.5');await input('Draft table width','1.5');expect(current.tables[1].geometry).toMatchObject({w:175,h:105});await click('Rotate selected table');expect(current.tables[1].geometry).toMatchObject({w:105,h:175});await click('Enlarge table');expect(current.tables[1].geometry.w).toBeGreaterThan(105);const before=current.tables[1].geometry.w;await click('Shrink table');expect(current.tables[1].geometry.w).toBeLessThan(before);expect(api.applyPlan).not.toHaveBeenCalled();expect(api.previewPlanEdits).not.toHaveBeenCalled();
 })
 it('resizes round tables using one diameter',async()=>{
  await click('Add round table to draft');await input('Draft table length','2');expect(current.tables[1].geometry).toMatchObject({w:140,h:140});expect(host.querySelector('[aria-label="Draft table width"]')).toBeNull();expect(api.applyPlan).not.toHaveBeenCalled();
 })
 it('marks both conflicting tables red and automatically clears the markers after correction',async()=>{
  await click('Add rectangular table to draft');await input('Draft horizontal position','4.3');await input('Draft vertical position','2.9');expect(host.querySelectorAll('.is-placement-error')).toHaveLength(2);expect(host.querySelectorAll('[aria-invalid=true]')).toHaveLength(2);expect(host.querySelectorAll('.draft-placement-problem')).toHaveLength(1);expect(host.querySelector('.draft-placement-problems')?.textContent).toContain('Tabletops overlap');expect(host.querySelector('.live-placement-links line')).not.toBeNull();await input('Draft horizontal position','18');await input('Draft vertical position','12');expect(host.querySelector('.is-placement-error')).toBeNull();expect(host.querySelector('.draft-placement-problems')).toBeNull();expect(api.applyPlan).not.toHaveBeenCalled();expect(api.previewPlanEdits).not.toHaveBeenCalled();
 })
});
