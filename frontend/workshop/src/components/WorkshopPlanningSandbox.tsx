import { useId, useRef, useState } from 'react'
import { workshopTablesApi, type SemesterPlan } from '../api/workshopTables'
import { useI18n } from '../i18n/i18nContext'
import { LiveWorkshopFloor } from './LiveWorkshopFloor'
import { BaselinePlanningTrial } from './BaselinePlanningTrial'

export function WorkshopPlanningSandbox() {
  const { language } = useI18n()
  const ar = language === 'ar'
  const text = (en: string, arabic: string) => ar ? arabic : en
  const [open, setOpen] = useState(false)
  const [visited, setVisited] = useState(false)
  const sectionId = useId()
  const toggle = useRef<HTMLButtonElement>(null)
  const [metric, setMetric] = useState(true)
  const [groupCount, setGroupCount] = useState(20)
  const [capacity, setCapacity] = useState(2)
  const [spareGroups, setSpareGroups] = useState(0)
  const [layout, setLayout] = useState<'CURRENT' | 'NEW'>('CURRENT')
  const [plan, setPlan] = useState<SemesterPlan | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const request = useRef(0)
  const reset = () => { setPlan(null); setError(false) }
  const run = async () => {
    const version = ++request.current
    setBusy(true); reset()
    try {
      const result = await workshopTablesApi.sandbox({ groupCount, capacity, spareGroups, layout })
      if (version === request.current) setPlan(result)
    } catch { if (version === request.current) setError(true) }
    finally { if (version === request.current) setBusy(false) }
  }
  const close = () => { request.current++; setBusy(false); setOpen(false); reset(); toggle.current?.focus() }
  return <section className="workshop-planning-sandbox">
    <h2><button ref={toggle} type="button" className="sandbox-toggle" id={`${sectionId}-toggle`} aria-expanded={open} aria-controls={`${sectionId}-content`} onClick={() => { if (open) close(); else { setVisited(true); setOpen(true) } }}><span className="sandbox-chevron" aria-hidden="true" /> {text('Try a group count', 'تجربة عدد المجموعات')}</button></h2>
    {visited && <div className="workshop-planning-content" id={`${sectionId}-content`} role="region" aria-labelledby={`${sectionId}-toggle`} hidden={!open}>
      <div className="sandbox-inline-heading"><strong>{text('Trial distribution — no saving', 'توزيع تجريبي — بدون حفظ')}</strong><button type="button" className="btn btn-ghost" onClick={close}>{text('Collapse trial', 'طي التجربة')}</button></div>
      <div className="sandbox-mode"><button className={metric ? 'btn btn-primary' : 'btn btn-ghost'} onClick={() => setMetric(true)}>{text('Original workshop layout', 'التقسيمة الأصلية')}</button><button className={!metric ? 'btn btn-primary' : 'btn btn-ghost'} onClick={() => setMetric(false)}>{text('Legacy drawing', 'الرسم السابق')}</button></div>
      {metric ? <BaselinePlanningTrial active={open} /> :
      <div className="form-stack" dir={ar ? 'rtl' : 'ltr'}>
        <p>{text('Enter a number only. Groups are numbered automatically. Actual groups and bookings are ignored in this trial and stay unchanged. There is no apply button.', 'أدخلي العدد فقط؛ المجموعات مرقمة تلقائياً. التجربة تتجاهل المجموعات والحجوزات الحقيقية ولا تغيّرها، ولا يوجد زر لتطبيقها.')}</p>
        <div className="sandbox-fields">
        <label>{text('Number of groups', 'عدد المجموعات')}<input className="input" type="number" min={0} max={200} value={groupCount} disabled={busy} onChange={e => { setGroupCount(Math.min(200, Math.max(0, Math.trunc(Number(e.target.value))))); reset() }} /></label>
        <label>{text('Layout for trial', 'التوزيع للتجربة')}<select aria-label={text('Layout for trial', 'التوزيع للتجربة')} className="input" value={layout} disabled={busy} onChange={e => { setLayout(e.target.value as 'CURRENT' | 'NEW'); reset() }}><option value="CURRENT">{text('Existing tables, without bookings', 'الطاولات الحالية، بدون حجوزات')}</option><option value="NEW">{text('New arrangement in the available map area', 'ترتيب جديد ضمن مساحة الخريطة المتاحة')}</option></select></label>
        <label>{text('Groups per new table', 'مجموعات لكل طاولة جديدة')}<select aria-label={text('Groups per new table', 'مجموعات لكل طاولة جديدة')} className="input" value={capacity} disabled={busy} onChange={e => { setCapacity(Number(e.target.value)); reset() }}><option value={1}>1</option><option value={2}>2</option></select></label>
        <label>{text('Spare group places', 'أماكن مجموعات احتياطية')}<input className="input" type="number" min={0} max={10} value={spareGroups} disabled={busy} onChange={e => { setSpareGroups(Math.min(10, Math.max(0, Math.trunc(Number(e.target.value))))); reset() }} /></label>
        </div>
        <button className="btn btn-primary" disabled={busy} onClick={() => void run()}>{busy ? text('Calculating…', 'جارٍ الحساب…') : text('Preview trial', 'معاينة التجربة')}</button>
        {error && <p role="alert">{text('Could not calculate the trial. Check the map geometry and retry.', 'تعذّر حساب التجربة. تحقق من أبعاد الخريطة وحاول مجدداً.')}</p>}
        {plan && <section aria-live="polite">
          <p>{text('Groups', 'المجموعات')}: {plan.groupCount} · {text('Tables', 'الطاولات')}: {plan.currentTableCount} → {plan.proposedTableCount}</p>
          <p>{text('Add', 'إضافة')}: {plan.additions.length} · {text('Remove empty tables', 'إزالة طاولات فارغة')}: {plan.removals.length} · {text('Spare places', 'أماكن احتياطية')}: {plan.spareGroups}</p>
          {!!plan.unplaced.length && <p role="alert">{text('Map space is insufficient. Unplaced groups', 'مساحة الخريطة غير كافية. مجموعات بلا مكان')}: {plan.unplaced.length}</p>}
          {!!plan.spareShortfall && <p>{text('Unavailable spare places', 'أماكن احتياطية غير متاحة')}: {plan.spareShortfall}</p>}
          <div className="semester-plan-map"><LiveWorkshopFloor tables={plan.tables.map(table => ({ ...table, assignments: table.occupants.map(id => ({ projectId: id, name: `#${Number(id.split('-')[1])}`, projectNumber: null, termId: 'simulation-only', revision: -1, members: [] })) }))} onSelect={() => {}} /></div>
        </section>}
        <small>{text('Map-relative space estimate; chair positions are illustrative, not a certified physical seating plan.', 'تقدير حسب مساحة الخريطة؛ أماكن الكراسي توضيحية وليست مخطط جلوس واقعي معتمداً.')}</small>
      </div>}
    </div>}
  </section>
}
