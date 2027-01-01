import { useEffect, useRef, useState } from 'react'
import { workshopTablesApi, type BaselinePlan, type LiveTable, type TrialProject } from '../api/workshopTables'
import { useI18n } from '../i18n/i18nContext'
import { LiveWorkshopFloor } from './LiveWorkshopFloor'
export const groupCode = (n: number) => `G${String(n).padStart(2, '0')}`
export function trialProject(n: number): TrialProject {
  const size = [[0.4, 0.3], [0.8, 0.6], [1.5, 0.8]][(n - 1) % 3]
  return { number: n, mode: 'TABLETOP', width: size[0], depth: size[1], basis: 'DEMO' }
}

export function BaselinePlanningTrial({ active = true }: { active?: boolean }) {
  const { language } = useI18n()
  const text = (en: string, ar: string) => language === 'ar' ? ar : en
  const [count, setCount] = useState(30)
  const [projects, setProjects] = useState<TrialProject[]>(() => Array.from({ length: 30 }, (_, i) => trialProject(i + 1)))
  const [allowSmaller, setAllowSmaller] = useState(true)
  const [plan, setPlan] = useState<BaselinePlan | null>(null)
  const [editing, setEditing] = useState(true)
  const [selected, setSelected] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const request = useRef(0)
  useEffect(() => () => { request.current++ }, [])
  useEffect(() => { if (!active) { request.current++; setBusy(false) } }, [active])
  const reset = () => { setPlan(null); setSelected(null); setError(false) }
  const changeCount = (value: number) => {
    const n = Math.min(200, Math.max(0, Math.trunc(value)))
    setCount(n); setProjects(current => Array.from({ length: n }, (_, i) => current[i] || trialProject(i + 1))); reset()
  }
  const changeProject = (number: number, change: Partial<TrialProject>) => { setProjects(current => current.map(p => p.number === number ? { ...p, ...change } : p)); reset() }
  const run = async () => {
    const version = ++request.current; setBusy(true); reset()
    try {
      const result = await workshopTablesApi.baselineSandbox({ groupCount: count, projects, allowSmaller, roomWidth: 25, roomDepth: 15, aisle: 1, clearance: 0.4 })
      if (request.current === version) { setPlan(result); setEditing(false) }
    } catch { if (request.current === version) setError(true) }
    finally { if (request.current === version) setBusy(false) }
  }
  const tables: LiveTable[] = plan?.tables.map((t, i) => ({ ...t, displayCode: t.proposed && !t.replaced ? `P${i + 1}` : t.id,
    analysisStatus: t.groups.some(n => plan.projects.find(p => p.number === n)?.mode === 'UNSPECIFIED') || plan.warnings.length > 0 ? 'conditional' : 'checked',
    assignments: t.groups.map(n => ({ projectId: `trial-${n}`, name: groupCode(n), projectNumber: groupCode(n), termId: 'baseline-simulation', revision: -1, members: [] })) })) || []
  const chosen = plan?.tables.find(t => t.id === selected)
  return <form className="form-stack baseline-trial" dir={language === 'ar' ? 'rtl' : 'ltr'} onSubmit={e => { e.preventDefault(); void run() }}>
    <p>{text('Keep the original workshop arrangement and joined table blocks. Fixed 2 × 1 m benches keep their joined blocks; block positions are mapped into the 25 × 15 m room. Group labels are G01, G02, etc.; table codes are R/C.', 'التقسيمة الأصلية وكتل الطاولات المتلاصقة محفوظة؛ الطاولات الثابتة 2 × 1 م تبقى بكتلها المتلاصقة، وتتوزع الكتل ضمن غرفة 25 × 15 م. G01 وG02 أرقام المجموعات، وR/C أرقام الطاولات.')}</p>
    <p className="trial-assumption">{text('The initial mixed project sizes are synthetic examples, not measurements of student projects. Change each group independently. The room is drawn at the adopted 25 × 15 m dimensions; fixed benches remain 2 × 1 m. Joined blocks stay together.', 'الأحجام المتنوعة الأولية أمثلة تجريبية وليست قياسات مشاريع الطلاب. عدّل كل مجموعة مستقلة. الرسم على المساحة المعتمدة 25 × 15 م؛ الطاولات الثابتة 2 × 1 م والكتل المتلاصقة تبقى معاً.')}</p>
    <label>{text('Number of groups', 'عدد المجموعات')}<input className="input" aria-label={text('Number of groups', 'عدد المجموعات')} type="number" min={0} max={200} step={1} value={count} disabled={busy} onChange={e => changeCount(Number(e.target.value))} /></label>
    <details open={editing} onToggle={e => setEditing(e.currentTarget.open)}><summary>{text('Project size for each group', 'حجم مشروع كل مجموعة')}</summary>
      <div className="baseline-profile-actions"><button className="btn btn-ghost" type="button" disabled={busy} onClick={() => { setProjects(Array.from({ length: count }, (_, i) => trialProject(i + 1))); reset() }}>{text('Generate varied trial sizes', 'توليد أحجام تجريبية متنوعة')}</button><button className="btn btn-ghost" type="button" disabled={busy} onClick={() => { setProjects(Array.from({ length: count }, (_, i) => ({ number: i + 1, mode: 'UNSPECIFIED', basis: 'UNKNOWN' }))); reset() }}>{text('Sizes are unknown', 'الأحجام غير معروفة')}</button></div>
      <div className="baseline-profiles"><table><thead><tr><th>{text('Group', 'المجموعة')}</th><th>{text('Project location', 'مكان المشروع')}</th><th>{text('Length (m)', 'الطول (م)')}</th><th>{text('Width (m)', 'العرض (م)')}</th><th>{text('Basis', 'الأساس')}</th></tr></thead><tbody>{projects.map(p => <tr key={p.number}>
        <th>{groupCode(p.number)}</th><td><select className="input" aria-label={`${groupCode(p.number)} ${text('location', 'المكان')}`} value={p.mode} disabled={busy} onChange={e => changeProject(p.number, { mode: e.target.value as TrialProject['mode'], width: p.width ?? 0.4, depth: p.depth ?? 0.3, basis: e.target.value === 'UNSPECIFIED' ? 'UNKNOWN' : p.basis === 'UNKNOWN' ? 'DEMO' : p.basis })}><option value="TABLETOP">{text('On the table', 'على الطاولة')}</option><option value="FLOOR">{text('On the floor + a table', 'أرضي مع طاولة')}</option><option value="UNSPECIFIED">{text('Unknown', 'غير محدد')}</option></select></td>
        {(['width', 'depth'] as const).map((key, i) => <td key={key}><input className="input" aria-label={`${groupCode(p.number)} ${text(i ? 'width' : 'length', i ? 'العرض' : 'الطول')}`} type="number" min={0.1} max={10} step={0.01} value={p[key] ?? ''} disabled={busy || p.mode === 'UNSPECIFIED'} onChange={e => changeProject(p.number, { [key]: Math.min(10, Math.max(0.1, Number(e.target.value))), basis: 'USER' })} /></td>)}
        <td>{p.basis === 'DEMO' ? text('Trial example', 'مثال تجريبي') : p.basis === 'UNKNOWN' ? text('Unknown', 'غير معروف') : text('Entered', 'مدخل')}</td>
      </tr>)}</tbody></table></div>
    </details>
    <label><input type="checkbox" checked={allowSmaller} disabled={busy} onChange={e => { setAllowSmaller(e.target.checked); reset() }} /> {text('Allow smaller new tables in checked free space', 'السماح بطاولات أصغر جديدة في الفراغ المتحقق')}</label>
    <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? text('Calculating…', 'جارٍ الحساب…') : text('Distribute on the original layout', 'وزّع على التقسيمة الأصلية')}</button>
    {error && <p role="alert">{text('Could not calculate the original layout. Reload and check the project dimensions.', 'تعذّر حساب التقسيمة الأصلية. أعد التحميل وتحقق من قياسات المشاريع.')}</p>}
    {plan && <section aria-live="polite">
      <strong>{text('Requested groups', 'المجموعات المطلوبة')}: {plan.requested} · {text('Placed', 'موزعة')}: {plan.placed} · {text('Without a place', 'بلا مكان')}: {plan.unplaced.length}</strong>
      <p className="trial-assumption">{text('Scale: a fixed bench is 2 × 1 m. The room is 25 × 15 m at 70 drawing units per metre. Table sizes use the same scale in both directions. Side passages are reserved; new tables need chair space and a clear aisle, including in the lower area.', 'المقياس: الطاولة الثابتة 2 × 1 م. الغرفة 25 × 15 م، بمقياس 70 وحدة رسم لكل متر؛ قياسات الطاولات على نفس المقياس بالاتجاهين. الجوانب ممرات محجوزة، وأي طاولة جديدة تحتاج مساحة للكراسي وممراً خالياً، بما فيها المنطقة السفلية.')}</p>
      {!!plan.provisional && <p role="status">{text('Provisional placements with missing project size', 'توزيع مبدئي لقياسات غير معروفة')}: {plan.provisional}. {text('These are not confirmed compatible placements.', 'هذا ليس تأكيداً لملاءمة المساحة.')}</p>}
      {!!plan.unplaced.length && <div role="alert" className="metric-limit"><strong>{text('Unplaced groups — not hidden', 'المجموعات غير الموزعة — غير مخفية')}</strong><ul>{plan.unplaced.map(p => <li key={p.group}>{groupCode(p.group)}: {p.reason === 'NEEDS_INFORMATION' ? text('Project dimensions are required.', 'قياسات المشروع مطلوبة.') : text('No checked space or compatible table for this project size.', 'لا يوجد فراغ متحقق أو طاولة مناسبة لحجم المشروع.')}</li>)}</ul></div>}
      <div className="baseline-plan-map"><LiveWorkshopFloor drawing={plan.drawing} tables={tables} showCodes floorProjects={plan.floors} onSelect={setSelected} /></div>
      {!!plan.relocations?.length && <p role="status">{text('Proposed round-table repositioning to free usable space', 'اقتراح تقريب ونقل الطاولات الدائرية لاستغلال الفراغ')}: {plan.relocations.map(t => t.id).join(' · ')}. {text('The existing rectangular blocks remain intact. Preview only — nothing saved.', 'كتل الطاولات المستطيلة محفوظة. معاينة فقط — لم يُحفظ أي تغيير.')}</p>}
      {chosen && <p className="baseline-selection"><strong>{chosen.id}</strong>: {chosen.groups.map(groupCode).join(' · ') || text('Empty', 'فارغة')} · {chosen.shape === 'ROUND' ? text('Round table', 'طاولة دائرية') : `${(Math.max(chosen.geometry.w, chosen.geometry.h) / 70).toFixed(2)} × ${(Math.min(chosen.geometry.w, chosen.geometry.h) / 70).toFixed(2)} m`}</p>}
      {!!plan.proposals.length && <ul>{plan.proposals.map(p => <li key={p.id}>{p.id}: <strong>{p.width.toFixed(2)} × {p.depth.toFixed(2)} m</strong> {p.replaces ? text('(round-table replacement proposal)', '(اقتراح استبدال دائرية)') : text('(new table proposal)', '(اقتراح طاولة جديدة)')}</li>)}</ul>}
      {!!plan.warnings.length && <div role="status">{plan.warnings.map((warning, i) => <p key={`${warning}-${i}`}>{warning === 'BASELINE_AISLE_NARROW' ? text('A requested aisle is wider than a baseline gap; the baseline has not been silently moved.', 'يوجد ممر مطلوب أوسع من فاصل بالتقسيمة الأصلية؛ لم نغيّر مواقعها بصمت.') : text('Some original furniture lies outside the entered room bounds; these positions are not accepted for placement.', 'بعض الأثاث الأصلي خارج حدود الغرفة المدخلة؛ لا نعتمد هذه المواقع للتوزيع.')}</p>)}</div>}
      <details><summary>{text('Group-to-table list', 'قائمة كل مجموعة وطاولتها')}</summary><ul>{[...projects].map(p => { const t = plan.tables.find(t => t.groups.includes(p.number)); return <li key={p.number}>{groupCode(p.number)} → {t?.id || text('Unplaced', 'غير موزعة')}</li> })}</ul></details>
      <small>{text('Room and furniture share one metric scale: 70 drawing units = 1m. Joined blocks keep their internal geometry; only their positions are translated into the room. Size and circulation checks are limited to this drawing, not a surveyed safety plan. No groups or table positions are saved.', 'الغرفة والأثاث على مقياس واحد: 70 وحدة رسم لكل متر. الكتل المتلاصقة تحفظ هندستها الداخلية ويتغير موقع الكتلة فقط ضمن الغرفة. التحقق محدود بالرسم وليس اعتماد سلامة مساحياً. لا تُحفظ مجموعات أو مواقع طاولات.')}</small>
    </section>}
  </form>
}
