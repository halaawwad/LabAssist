import { useState } from 'react'
import { workshopTablesApi as api, type LiveTable } from '../api/workshopTables'
import { useI18n } from '../i18n/i18nContext'
import { LiveWorkshopFloor } from './LiveWorkshopFloor'

export function ManualWorkshopEditor({tables,onApplied}:{tables:LiveTable[];onApplied:()=>Promise<void>}) {
  const {language}=useI18n(),text=(en:string,ar:string)=>language==='ar'?ar:en
  const [selected,setSelected]=useState<string|null>(null),[draft,setDraft]=useState<LiveTable|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('')
  const original=tables.find(t=>t.id===selected)
  const displayed=draft?(original?tables.map(t=>t.id===draft.id?draft:t):[...tables,draft]):tables
  const choose=(id:string)=>{if(id==='manual-new')return;setSelected(id);setDraft(null);setError('')}
  const change=(geometry:LiveTable['geometry'])=>{const t=draft||original;if(t){setDraft({...t,geometry,proposed:true});setError('')}}
  const g=(draft||original)?.geometry
  let issue=''
  if(draft) {
    const p=draft.geometry
    if(p.cx-p.w/2<105||p.cy-p.h/2<105||p.cx+p.w/2>1570||p.cy+p.h/2>945) issue=text('Outside the usable floor or too close to walls/entrance.','خارج المساحة المتاحة أو قريب من الجدران/المدخل.')
    else if(tables.some(t=>t.id!==draft.id&&Math.max(Math.abs(p.cx-t.geometry.cx)-(p.w+t.geometry.w)/2,Math.abs(p.cy-t.geometry.cy)-(p.h+t.geometry.h)/2)<140-1e-6)) issue=text('Keep chair space and a clear aisle; move the preview farther from the other tables.','اترك مساحة الكراسي وممراً خالياً؛ أبعد المعاينة عن الطاولات الأخرى.')
  }
  const apply=async()=>{
    if(!draft||issue||busy)return
    setBusy(true);setError('')
    try {if(original)await api.manualMove(original,draft.geometry);else await api.manualCreate(draft.shape,draft.geometry);setDraft(null);setSelected(null);try{await onApplied()}catch{setError(text('Saved successfully. Reload the map to see the updated arrangement.','تم الحفظ. أعد تحميل الخريطة لرؤية الترتيب المحدث.'))}}
    catch {setError(text('Not applied. The map may have changed or the position is blocked. Reload and preview again.','لم يُطبّق؛ قد تكون الخريطة تغيرت أو الموقع غير مناسب. أعد التحميل والمعاينة.'))}
    finally{setBusy(false)}
  }
  return <details className="workshop-planning-sandbox manual-workshop-editor"><summary>{text('Manual table arrangement','ترتيب الطاولات يدوياً')}</summary><div className="workshop-planning-content">
    <p>{text('Drag the move handle or select a table and edit its position. The preview keeps its groups. Nothing changes until Approve and apply.','اسحب علامة التحريك أو اختر طاولة وعدّل موقعها. تبقى مجموعاتها عليها؛ لا يتغير شيء قبل موافقة وتطبيق.')}</p>
    <div className="page-toolbar">{(['RECT','ROUND'] as const).map(shape=><button type="button" className="btn btn-ghost" disabled={busy} key={shape} onClick={()=>{setSelected(null);setError('');setDraft({id:'manual-new',shape,capacity:1,assignments:[],proposed:true,geometry:{cx:1155,cy:805,w:shape==='RECT'?140:122,h:shape==='RECT'?70:122}})}}>{shape==='RECT'?text('Preview new rectangular table','معاينة طاولة مستطيلة جديدة'):text('Preview new round table','معاينة طاولة دائرية جديدة')}</button>)}</div>
    <div className="baseline-plan-map"><LiveWorkshopFloor drawing={{width:1750,height:1050}} tables={displayed} showCodes onSelect={choose} onMove={busy?undefined:(id,cx,cy)=>{const t=displayed.find(t=>t.id===id)!;setSelected(t.id==='manual-new'?null:id);setDraft({...t,proposed:true,geometry:{...t.geometry,cx:Math.round(cx/7)*7,cy:Math.round(cy/7)*7}});setError('')}}/></div>
    {g&&<div className="form-stack"><strong>{draft?.id||selected} · {(draft||original)?.assignments.map(a=>a.name).join(' · ')}</strong><div className="sandbox-fields">
      <label>{text('Horizontal position (m)','الموقع الأفقي (م)')}<input className="input" type="number" step="0.1" disabled={busy} aria-label="Manual horizontal position" value={Number((g.cx/70).toFixed(2))} onChange={e=>change({...g,cx:Number(e.target.value)*70})}/></label>
      <label>{text('Vertical position (m)','الموقع العمودي (م)')}<input className="input" type="number" step="0.1" disabled={busy} aria-label="Manual vertical position" value={Number((g.cy/70).toFixed(2))} onChange={e=>change({...g,cy:Number(e.target.value)*70})}/></label>
    </div><button type="button" className="btn btn-ghost" disabled={busy} onClick={()=>change({...g,w:g.h,h:g.w})}>{text('Rotate table','تدوير الطاولة')}</button></div>}
    {issue&&<p role="alert">{issue}</p>}{error&&<p role="alert">{error}</p>}
    {draft&&<div className="page-toolbar"><button type="button" className="btn btn-primary" disabled={busy||!!issue} onClick={()=>void apply()}>{text('Approve and apply manual change','موافقة وتطبيق التعديل اليدوي')}</button><button type="button" className="btn btn-ghost" disabled={busy} onClick={()=>{setDraft(null);setSelected(null);setError('')}}>{text('Cancel preview','إلغاء المعاينة')}</button></div>}
  </div></details>
}
