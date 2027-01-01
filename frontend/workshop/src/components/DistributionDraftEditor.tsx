import { useState,useRef,useEffect } from 'react'
import {workshopTablesApi as api,type SemesterPlan,type LiveTable,type TableProject} from '../api/workshopTables'
import {LiveWorkshopFloor} from './LiveWorkshopFloor'
import {planErrorMessage} from '../api/planError'
import {useI18n} from '../i18n/i18nContext'
import {validateManualPlacement,PlacementError} from '../../../../backend/api/src/workshop-tables/manual-placement'

export function DistributionDraftEditor({plan,tables,projects,onChange}:{plan:SemesterPlan;tables:LiveTable[];projects:TableProject[];onChange:(p:SemesterPlan)=>void}) {
 const {language}=useI18n(),text=(en:string,ar:string)=>language==='ar'?ar:en
 const [selected,setSelected]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[zoom,setZoom]=useState(1)
 const alive=useRef(true);useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[])
 const chosen=plan.tables.find(t=>t.id===selected)
 const mapRef=useRef<HTMLDivElement>(null)
 const code=(id:string)=>id.startsWith('T-')?`N${plan.tables.findIndex(t=>t.id===id)+1}`:id
 const checkedProblems=plan.tables.flatMap(t=>{
   const old=tables.find(o=>o.id===t.id)?.geometry,g=t.geometry
   if(old&&old.cx===g.cx&&old.cy===g.cy&&old.w===g.w&&old.h===g.h)return []
   try{validateManualPlacement(plan.tables,g,t.id,tables);return []}catch(cause){const e=cause as PlacementError;return [{id:t.id,otherId:e.otherId,code:e.code,gap:e.gap,required:e.requiredGap}]}
 })
 const problemKey=(p:typeof checkedProblems[number])=>p.otherId?[p.id,p.otherId].sort().join('|'):p.id
 const problems=checkedProblems.filter((p,i,a)=>a.findIndex(q=>problemKey(q)===problemKey(p))===i)
 const diagnosticIds=[...new Set(problems.filter(p=>p.code!=='CLEARANCE').flatMap(p=>p.otherId?[p.id,p.otherId]:[p.id]))]
 const locate=(id:string)=>{setSelected(id);[...mapRef.current?.querySelectorAll<HTMLElement>('[data-table-id]')||[]].find(e=>e.dataset.tableId===id)?.scrollIntoView?.({behavior:'smooth',block:'center',inline:'center'})}
 const dimension=(value:number)=>Math.round(Math.min(4,Math.max(.5,value))*70)
 const resize=(w:number,h:number)=>{if(chosen)update(chosen.id,{...chosen.geometry,w,h})}
 const scaleChosen=(factor:number)=>{if(chosen){const w=dimension(chosen.geometry.w/70*factor),h=chosen.shape==='ROUND'?w:dimension(chosen.geometry.h/70*factor);resize(w,h)}}
 const update=(id:string,g:LiveTable['geometry'])=>{setSelected(id);setError('');onChange({...plan,tables:plan.tables.map(t=>t.id===id?{...t,geometry:g}:t)})}
 const add=(shape:'RECT'|'ROUND')=>{
   const id=`T-draft-${crypto.randomUUID()}`
   let geometry:LiveTable['geometry']|undefined
   for(const [w,h] of shape==='ROUND'?[[122,122]]:[[140,70],[70,140]]) {
   if(geometry)break
   for(let cy=945-h/2;cy>=105+h/2&&!geometry;cy-=14)for(let cx=105+w/2;cx+w/2<=1570;cx+=14){
     const candidate={cx,cy,w,h};try{validateManualPlacement([...plan.tables,{id,shape,geometry:candidate}],candidate,id);geometry=candidate;break}catch{/* Keep searching with the same rules as the server. */}
   }
   }
   if(!geometry){setError(text('No checked location for a full-size table with chair and aisle clearance. Move tables first; its size will not be reduced.','لا يوجد موقع متحقق لطاولة بالحجم الكامل مع الكراسي والممر. حرّك الطاولات أولاً؛ لن نصغّر الطاولة لتدخل.'));return}
   setSelected(id);setError('');onChange({...plan,tables:[...plan.tables,{id,shape,capacity:plan.options.capacity,geometry,occupants:[]}]})
 }
 const recalculate=async()=>{setBusy(true);setError('');try{const next=await api.previewPlanEdits(plan);if(alive.current)onChange(next)}catch(cause){if(alive.current)setError(planErrorMessage(cause,language==='ar'))}finally{if(alive.current)setBusy(false)}}
 return <div className="form-stack distribution-draft-editor"><p>{text('Edit this proposed distribution directly. Drag a move handle, add a table, or change its position. All edits stay in this draft until approval.','عدّل نفس التوزيع المقترح: اسحب علامة التحريك، أضف طاولة أو غيّر موقعها. كل التعديلات تبقى مسودة حتى الموافقة.')}</p>
 <p className="trial-assumption">{text('Workshop base','أساس الورشة')}: {plan.baseTableIds?.length??tables.filter(t=>/^(?:R(?:[1-9]|1\d|2[0-5])|C[1-3])$/.test(t.id)).length} {text('original tables retained. Room 25 × 15 m. Default new bench: 2 × 1 m; round tabletop: Ø 1.74 m. You may explicitly resize the selected table; the system never shrinks it automatically.','طاولة أصلية محفوظة. الغرفة 25 × 15 م. القياس الافتراضي للمستطيلة الجديدة 2 × 1 م، والدائرية قطرها 1.74 م. يمكنك تعديل حجم الطاولة المحددة يدويًا؛ الموقع لا يصغّرها تلقائيًا.')}</p>
 <div className="page-toolbar"><button type="button" className="btn btn-ghost" disabled={busy} onClick={()=>add('RECT')}>{text('Add rectangular table to draft','إضافة طاولة مستطيلة للمسودة')}</button><span>2 × 1 m</span><button type="button" className="btn btn-ghost" disabled={busy} onClick={()=>add('ROUND')}>{text('Add round table to draft','إضافة طاولة دائرية للمسودة')}</button><span>Ø 1.74 m</span></div>
 <div className="page-toolbar"><button type="button" className="btn btn-ghost" disabled={zoom<=1} onClick={()=>setZoom(z=>Math.max(1,z-.25))}>{text('Zoom out','تصغير العرض')}</button><span>{Math.round(zoom*100)}%</span><button type="button" className="btn btn-ghost" disabled={zoom>=2} onClick={()=>setZoom(z=>Math.min(2,z+.25))}>{text('Zoom in','تكبير العرض')}</button><button type="button" className="btn btn-ghost" onClick={()=>setZoom(1)}>{text('Fit room','إظهار الغرفة كاملة')}</button></div>

 <div className="semester-plan-map" ref={mapRef}><div className="draft-zoom-surface" style={{width:`${zoom*100}%`}}><LiveWorkshopFloor diagnosticIds={diagnosticIds} diagnosticLinks={problems.filter(p=>p.otherId&&p.code!=='CLEARANCE').map(p=>({from:p.id,to:p.otherId!}))} drawing={{width:1750,height:1050}} tables={plan.tables.map((t,i)=>({...t,displayCode:t.id.startsWith('T-')?`N${i+1}`:t.id,assignments:t.occupants.map(id=>tables.flatMap(t=>t.assignments).find(a=>a.projectId===id)||{projectId:id,name:projects.find(p=>p.id===id)?.name||id,projectNumber:null,termId:plan.options.termId,revision:-1,members:[]})}))} showCodes onSelect={setSelected} onMove={busy?undefined:(id,cx,cy)=>{const t=plan.tables.find(t=>t.id===id)!,saved=tables.find(t=>t.id===id)?.geometry;update(id,{...t.geometry,cx:saved&&Math.abs(cx-saved.cx)<=3.5?saved.cx:Math.round(cx/7)*7,cy:saved&&Math.abs(cy-saved.cy)<=3.5?saved.cy:Math.round(cy/7)*7})}}/></div></div>
 {!!problems.length&&<div className="draft-placement-problems" role="alert">{problems.map(p=><button type="button" className="draft-placement-problem" key={p.id} style={p.code==='CLEARANCE'?{background:'#f6f5ec',borderColor:'#c9c6af',color:'#665f3c'}:undefined} onClick={()=>locate(p.id)}><strong>{code(p.id)}{p.otherId?` ↔ ${code(p.otherId)}`:''}</strong> — {p.code==='BOUNDARY'?text('Room boundary or entrance: move this table inside the usable floor.','حدود الغرفة أو المدخل: حرّك الطاولة داخل المساحة المتاحة.'):p.code==='OVERLAP'?text('Tabletops overlap. Move the red table away.','سطحا الطاولتين متداخلان؛ أبعد الطاولة الحمراء.'):text('Optional aisle guidance; you may approve this spacing.','ملاحظة اختيارية للممر؛ يمكنك اعتماد هذه المسافة.')} {p.gap!==undefined&&p.gap>=0&&<span>{text('Gap','الفاصل')}: {(p.gap/70).toFixed(2)} m · {text('Suggested','المقترح')}: {((p.required??140)/70).toFixed(2)} m.</span>} <span>{text('Locate on map','إظهار على الخريطة')}</span></button>)}</div>}
 {chosen&&tables.some(t=>t.id===chosen.id)&&<button type="button" className="btn btn-ghost" disabled={busy} onClick={()=>{const saved=tables.find(t=>t.id===chosen.id)!;update(chosen.id,{...saved.geometry})}}>{text('Restore saved position and size','إرجاع الموقع والقياس المحفوظين')}</button>}
 {chosen&&<p className="draft-table-measurement"><strong>{chosen.id.startsWith('T-')?`N${plan.tables.indexOf(chosen)+1}`:chosen.id}</strong> · {text('Tabletop dimensions','قياس سطح الطاولة')}: {(chosen.geometry.w/70).toFixed(2)} × {(chosen.geometry.h/70).toFixed(2)} m</p>}
 {chosen&&<div className="form-stack"><div className="sandbox-fields"><label>{chosen.shape==='ROUND'?text('Diameter (m)','القطر (م)'):text('Table length (m)','طول الطاولة (م)')}<input className="input" aria-label="Draft table length" type="number" min="0.5" max="4" step="0.1" disabled={busy} value={Number((chosen.geometry.w/70).toFixed(2))} onChange={e=>{const w=dimension(Number(e.target.value));resize(w,chosen.shape==='ROUND'?w:chosen.geometry.h)}}/></label>{chosen.shape!=='ROUND'&&<label>{text('Table width (m)','عرض الطاولة (م)')}<input className="input" aria-label="Draft table width" type="number" min="0.5" max="4" step="0.1" disabled={busy} value={Number((chosen.geometry.h/70).toFixed(2))} onChange={e=>resize(chosen.geometry.w,dimension(Number(e.target.value)))}/></label>}</div><div className="page-toolbar"><button type="button" className="btn btn-ghost" disabled={busy} onClick={()=>scaleChosen(1.1)}>{text('Enlarge table','تكبير الطاولة')}</button><button type="button" className="btn btn-ghost" disabled={busy} onClick={()=>scaleChosen(1/1.1)}>{text('Shrink table','تصغير الطاولة')}</button></div><small>{text('Resizing changes the actual tabletop measurement in this draft, not the map zoom. Confirm that its project still fits; the placement check verifies space and aisles.','تعديل الحجم يغيّر قياس سطح الطاولة فعليًا بالمسودة، وليس زوم الخريطة. تأكد أن المشروع ما زال يناسبه؛ فحص الموقع يتحقق من المساحة والممرات.')}</small></div>}
 {chosen&&<div className="sandbox-fields"><label>{text('Horizontal position (m)','الموقع الأفقي (م)')}<input className="input" aria-label="Draft horizontal position" type="number" step="0.1" disabled={busy} value={Number((chosen.geometry.cx/70).toFixed(2))} onChange={e=>update(chosen.id,{...chosen.geometry,cx:Number(e.target.value)*70})}/></label><label>{text('Vertical position (m)','الموقع العمودي (م)')}<input className="input" aria-label="Draft vertical position" type="number" step="0.1" disabled={busy} value={Number((chosen.geometry.cy/70).toFixed(2))} onChange={e=>update(chosen.id,{...chosen.geometry,cy:Number(e.target.value)*70})}/></label><button type="button" className="btn btn-ghost" disabled={busy} onClick={()=>update(chosen.id,{...chosen.geometry,w:chosen.geometry.h,h:chosen.geometry.w})}>{text('Rotate selected table','تدوير الطاولة المحددة')}</button></div>}
 <button type="button" className="btn btn-ghost" disabled={busy} onClick={()=>void recalculate()}>{text('Check draft and update group placement','فحص المسودة وتحديث توزيع المجموعات')}</button>{error&&<p role="alert">{error}</p>}
 </div>
}
