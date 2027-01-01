import { useState,useRef,useEffect } from 'react'
import {workshopTablesApi as api,type SemesterPlan,type LiveTable,type TableProject} from '../api/workshopTables'
import {LiveWorkshopFloor} from './LiveWorkshopFloor'
import {useI18n} from '../i18n/i18nContext'

export function DistributionDraftEditor({plan,tables,projects,onChange}:{plan:SemesterPlan;tables:LiveTable[];projects:TableProject[];onChange:(p:SemesterPlan)=>void}) {
 const {language}=useI18n(),text=(en:string,ar:string)=>language==='ar'?ar:en
 const [selected,setSelected]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[zoom,setZoom]=useState(1)
 const alive=useRef(true);useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[])
 const chosen=plan.tables.find(t=>t.id===selected)
 const update=(id:string,g:LiveTable['geometry'])=>{setSelected(id);setError('');onChange({...plan,tables:plan.tables.map(t=>t.id===id?{...t,geometry:g}:t)})}
 const add=(shape:'RECT'|'ROUND')=>{
   let geometry:LiveTable['geometry']|undefined
   for(const [w,h] of shape==='ROUND'?[[122,122]]:[[140,70],[70,140]]) {
   if(geometry)break
   for(let cy=945-h/2;cy>=105+h/2&&!geometry;cy-=14)for(let cx=105+w/2;cx+w/2<=1570;cx+=14){
     if(plan.tables.every(t=>Math.max(Math.abs(cx-t.geometry.cx)-(w+t.geometry.w)/2,Math.abs(cy-t.geometry.cy)-(h+t.geometry.h)/2)>=140-1e-6)){geometry={cx,cy,w,h};break}
   }
   }
   if(!geometry){setError(text('No checked location for a full-size table with chair and aisle clearance. Move tables first; its size will not be reduced.','لا يوجد موقع متحقق لطاولة بالحجم الكامل مع الكراسي والممر. حرّك الطاولات أولاً؛ لن نصغّر الطاولة لتدخل.'));return}
   const id=`T-draft-${crypto.randomUUID()}`;setSelected(id);setError('');onChange({...plan,tables:[...plan.tables,{id,shape,capacity:plan.options.capacity,geometry,occupants:[]}]})
 }
 const recalculate=async()=>{setBusy(true);setError('');try{const next=await api.previewPlanEdits(plan);if(alive.current)onChange(next)}catch{if(alive.current)setError(text('Cannot validate this draft. Check table spacing and walls, or reload if the map changed. Nothing was saved.','تعذّر اعتماد المعاينة؛ تحقق من المسافات والجدران، أو أعد الاقتراح إذا تغيرت الخريطة. لم يُحفظ شيء.'))}finally{if(alive.current)setBusy(false)}}
 return <div className="form-stack distribution-draft-editor"><p>{text('Edit this proposed distribution directly. Drag a move handle, add a table, or change its position. All edits stay in this draft until approval.','عدّل نفس التوزيع المقترح: اسحب علامة التحريك، أضف طاولة أو غيّر موقعها. كل التعديلات تبقى مسودة حتى الموافقة.')}</p>
 <p className="trial-assumption">{text('Workshop base','أساس الورشة')}: {plan.baseTableIds?.length??tables.filter(t=>/^(?:R(?:[1-9]|1\d|2[0-5])|C[1-3])$/.test(t.id)).length} {text('original tables retained. Room 25 × 15 m. New rectangular bench: 2 × 1 m; round tabletop: Ø 1.74 m (adopted model). Sizes never shrink to fit.','طاولة أصلية محفوظة. الغرفة 25 × 15 م. المستطيلة الجديدة 2 × 1 م، والدائرية قطرها 1.74 م حسب النموذج المعتمد. لا نصغّر الطاولات لتناسب الفراغ.')}</p>
 <div className="page-toolbar"><button type="button" className="btn btn-ghost" disabled={busy} onClick={()=>add('RECT')}>{text('Add rectangular table to draft','إضافة طاولة مستطيلة للمسودة')}</button><span>2 × 1 m</span><button type="button" className="btn btn-ghost" disabled={busy} onClick={()=>add('ROUND')}>{text('Add round table to draft','إضافة طاولة دائرية للمسودة')}</button><span>Ø 1.74 m</span></div>
 <div className="page-toolbar"><button type="button" className="btn btn-ghost" disabled={zoom<=1} onClick={()=>setZoom(z=>Math.max(1,z-.25))}>{text('Zoom out','تصغير العرض')}</button><span>{Math.round(zoom*100)}%</span><button type="button" className="btn btn-ghost" disabled={zoom>=2} onClick={()=>setZoom(z=>Math.min(2,z+.25))}>{text('Zoom in','تكبير العرض')}</button><button type="button" className="btn btn-ghost" onClick={()=>setZoom(1)}>{text('Fit room','إظهار الغرفة كاملة')}</button></div>
 <div className="semester-plan-map"><div className="draft-zoom-surface" style={{width:`${zoom*100}%`}}><LiveWorkshopFloor drawing={{width:1750,height:1050}} tables={plan.tables.map((t,i)=>({...t,displayCode:t.id.startsWith('T-')?`N${i+1}`:t.id,assignments:t.occupants.map(id=>tables.flatMap(t=>t.assignments).find(a=>a.projectId===id)||{projectId:id,name:projects.find(p=>p.id===id)?.name||id,projectNumber:null,termId:plan.options.termId,revision:-1,members:[]})}))} showCodes onSelect={setSelected} onMove={busy?undefined:(id,cx,cy)=>{const t=plan.tables.find(t=>t.id===id)!;update(id,{...t.geometry,cx:Math.round(cx/7)*7,cy:Math.round(cy/7)*7})}}/></div></div>
 {chosen&&<p className="draft-table-measurement"><strong>{chosen.id.startsWith('T-')?`N${plan.tables.indexOf(chosen)+1}`:chosen.id}</strong> · {text('Tabletop dimensions','قياس سطح الطاولة')}: {(chosen.geometry.w/70).toFixed(2)} × {(chosen.geometry.h/70).toFixed(2)} m</p>}
 {chosen&&<div className="sandbox-fields"><label>{text('Horizontal position (m)','الموقع الأفقي (م)')}<input className="input" aria-label="Draft horizontal position" type="number" step="0.1" disabled={busy} value={Number((chosen.geometry.cx/70).toFixed(2))} onChange={e=>update(chosen.id,{...chosen.geometry,cx:Number(e.target.value)*70})}/></label><label>{text('Vertical position (m)','الموقع العمودي (م)')}<input className="input" aria-label="Draft vertical position" type="number" step="0.1" disabled={busy} value={Number((chosen.geometry.cy/70).toFixed(2))} onChange={e=>update(chosen.id,{...chosen.geometry,cy:Number(e.target.value)*70})}/></label><button type="button" className="btn btn-ghost" disabled={busy} onClick={()=>update(chosen.id,{...chosen.geometry,w:chosen.geometry.h,h:chosen.geometry.w})}>{text('Rotate selected table','تدوير الطاولة المحددة')}</button></div>}
 <button type="button" className="btn btn-ghost" disabled={busy} onClick={()=>void recalculate()}>{text('Check draft and update group placement','فحص المسودة وتحديث توزيع المجموعات')}</button>{error&&<p role="alert">{error}</p>}
 </div>
}
