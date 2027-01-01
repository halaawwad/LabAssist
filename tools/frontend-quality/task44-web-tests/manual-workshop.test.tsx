// @vitest-environment jsdom
import { act } from 'react'
import {createRoot,type Root} from 'react-dom/client'
import {describe,it,expect,vi,beforeEach,afterEach} from 'vitest'
const api=vi.hoisted(()=>({manualMove:vi.fn(),manualCreate:vi.fn()}))
vi.mock('../../../frontend/workshop/src/api/workshopTables',()=>({workshopTablesApi:api}))
vi.mock('../../../frontend/workshop/src/i18n/i18nContext',()=>({useI18n:()=>({language:'en'})}))
import {ManualWorkshopEditor} from '../../../frontend/workshop/src/components/ManualWorkshopEditor'
const table={id:'R1',shape:'RECT' as const,capacity:1,geometry:{cx:300,cy:200,w:140,h:70},assignments:[{projectId:'p',name:'Test group',projectNumber:null,termId:'t',revision:2,members:[]}]}
let host:HTMLDivElement,root:Root;const applied=vi.fn()
async function click(name:string){await act(async()=>{[...host.querySelectorAll('button')].find(b=>b.textContent===name)!.click()})}
async function input(label:string,value:string){const e=host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(e,value);e.dispatchEvent(new Event('input',{bubbles:true}))})}
describe('manual layout explicit approval',()=>{
beforeEach(async()=>{Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});vi.resetAllMocks();host=document.createElement('div');document.body.append(host);root=createRoot(host);await act(async()=>root.render(<ManualWorkshopEditor tables={[table]} onApplied={applied}/>))})
afterEach(async()=>{await act(async()=>root.unmount());host.remove()})
it('keeps groups visible and does not save selection or previews',async()=>{
expect(host.textContent).toContain('Test group');await act(async()=>host.querySelector<HTMLButtonElement>('[data-table-id=R1]')!.click());await input('Manual horizontal position','10');await input('Manual vertical position','7');expect(api.manualMove).not.toHaveBeenCalled();await click('Cancel preview');expect(api.manualMove).not.toHaveBeenCalled();expect(applied).not.toHaveBeenCalled()
})
it('blocks invalid placement before sending a request',async()=>{
await click('Preview new rectangular table');await input('Manual horizontal position','0');expect(host.querySelector('[role=alert]')?.textContent).toContain('Outside');const button=[...host.querySelectorAll('button')].find(b=>b.textContent==='Approve and apply manual change')!;expect(button.disabled).toBe(true);expect(api.manualCreate).not.toHaveBeenCalled()
})
it('saves a move only when approval is clicked, retaining assignments',async()=>{
await act(async()=>host.querySelector<HTMLButtonElement>('[data-table-id=R1]')!.click());await input('Manual horizontal position','10');await input('Manual vertical position','7');await click('Rotate table');await click('Approve and apply manual change');expect(api.manualMove).toHaveBeenCalledWith(table,{cx:700,cy:490,w:70,h:140});expect(applied).toHaveBeenCalledOnce();expect(table.assignments[0].projectId).toBe('p')
})
it('keeps failed approvals visible and allows cancellation',async()=>{
api.manualCreate.mockRejectedValueOnce(new Error('changed'));await click('Preview new round table');await click('Approve and apply manual change');expect(host.querySelector('[role=alert]')?.textContent).toContain('Not applied');expect(applied).not.toHaveBeenCalled();await click('Cancel preview')
})
it('distinguishes a successful save from a later map-refresh failure',async()=>{
applied.mockRejectedValueOnce(new Error('offline'));await click('Preview new rectangular table');await click('Approve and apply manual change');expect(api.manualCreate).toHaveBeenCalledOnce();expect(host.querySelector('[role=alert]')?.textContent).toContain('Saved successfully');expect(host.textContent).not.toContain('Approve and apply manual change')
})
});
