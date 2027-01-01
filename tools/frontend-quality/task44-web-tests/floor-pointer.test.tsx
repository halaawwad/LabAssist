// @vitest-environment jsdom
import {act} from 'react'
import {createRoot,type Root} from 'react-dom/client'
import {beforeEach,afterEach,it,expect,vi} from 'vitest'
import {LiveWorkshopFloor} from '../../../frontend/workshop/src/components/LiveWorkshopFloor'
const table={id:'R1',shape:'RECT' as const,capacity:1,geometry:{cx:700,cy:500,w:140,h:70},assignments:[]}
let root:Root,host:HTMLDivElement,handle:HTMLElement;const move=vi.fn(),select=vi.fn()
async function pointer(type:string,x=350,y=370,button=0){await act(async()=>{const e=new Event(type,{bubbles:true,cancelable:true});Object.assign(e,{pointerId:1,clientX:x,clientY:y,button});handle.dispatchEvent(e)})}
beforeEach(async()=>{Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});vi.clearAllMocks();host=document.createElement('div');document.body.append(host);root=createRoot(host);await act(async()=>root.render(<LiveWorkshopFloor tables={[table]} drawing={{width:1750,height:1050}} onSelect={select} onMove={move}/>));host.querySelector('.live-workshop-floor')!.getBoundingClientRect=()=>({left:100,top:200,width:700,height:420,right:800,bottom:620,x:100,y:200,toJSON:()=>({})});handle=host.querySelector('.manual-drag-handle')!;Object.assign(handle,{setPointerCapture:vi.fn(),hasPointerCapture:()=>true,releasePointerCapture:vi.fn()})})
afterEach(async()=>{await act(async()=>root.unmount());host.remove()})
it('preserves the grab offset and prevents a release or click jump',async()=>{
 await pointer('pointerdown');expect(move).not.toHaveBeenCalled();await pointer('pointermove',378,358);expect(move).toHaveBeenLastCalledWith('R1',770,470);await pointer('pointerup',378,358);const count=move.mock.calls.length;await pointer('pointermove',400,400);expect(move).toHaveBeenCalledTimes(count);await act(async()=>host.querySelector('button')!.click());expect(select).toHaveBeenCalledTimes(1);
})
it('clamps an off-canvas drag and restores the preview when cancelled',async()=>{
 await pointer('pointerdown');await pointer('pointermove',-100,-100);expect(move).toHaveBeenLastCalledWith('R1',70,35);await pointer('pointercancel');expect(move).toHaveBeenLastCalledWith('R1',700,500);
})
it('ignores secondary buttons and stops after pointer capture is lost',async()=>{
 await pointer('pointerdown',350,370,2);await pointer('pointermove',400,400);expect(move).not.toHaveBeenCalled();await pointer('pointerdown');await pointer('lostpointercapture');await pointer('pointermove',400,400);expect(move).not.toHaveBeenCalled();
})
