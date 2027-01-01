import { useCallback, useEffect, useState, type DragEvent } from 'react'
import { workshopTablesApi as api, type Clearance, type LiveTable, type TableProject, type WorkshopTerm, type SemesterPlan } from '../api/workshopTables'
import { PageHeader } from '../components/PageHeader'
import { Modal } from '../components/Modal'
import { FilterChips } from '../components/FilterChips'
import { MapLegend } from '../components/WorkshopFloor'
import { eligibleGroups, GroupSelector, groupIdentifier } from '../components/LiveTableDetails'
import { LiveWorkshopFloor } from '../components/LiveWorkshopFloor'
import { useI18n } from '../i18n/i18nContext'
import { WorkshopPlanningSandbox } from '../components/WorkshopPlanningSandbox'
import { ManualWorkshopEditor } from '../components/ManualWorkshopEditor'

export function LiveWorkshopMapPage() {
  const { language, t } = useI18n()
  const ar = language === 'ar'
  const text = (en: string, arabic: string) => ar ? arabic : en
  const [tables, setTables] = useState<LiveTable[]>([])
  const [terms, setTerms] = useState<WorkshopTerm[]>([])
  const [term, setTerm] = useState('')
  const [projects, setProjects] = useState<TableProject[]>([])
  const [projectsTerm, setProjectsTerm] = useState('')
  const [groupsLoading, setGroupsLoading] = useState(false)
  const [groupsFailed, setGroupsFailed] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [project, setProject] = useState('')
  const [swapProject, setSwapProject] = useState('')
  const [capacity, setCapacity] = useState(1)
  const [plan, setPlan] = useState<SemesterPlan | null>(null)
  const [spareGroups, setSpareGroups] = useState(0)
  const [planError, setPlanError] = useState('')
  const [clearance, setClearance] = useState<Clearance[] | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'assigned' | 'free' | 'shared'>('all')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const load = useCallback(async () => {
    const [nextTables, nextTerms] = await Promise.all([api.list(), api.terms()])
    setTables(nextTables)
    setTerms(nextTerms)
    setTerm(current => current || nextTerms.find(item => item.isCurrent && item.eligibleGroupCount > 0)?.id || nextTerms.find(item => item.isCurrent)?.id || nextTerms[0]?.id || '')
  }, [])
  useEffect(() => {
    let alive = true
    load().catch(() => { if (alive) setError('load') }).finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [load])
  useEffect(() => {
    let alive = true
    if (!term) { setProjects([]); setProjectsTerm(''); return }
    setGroupsLoading(true)
    setGroupsFailed(false)
    setProjectsTerm('')
    api.projects(term).then(items => { if (alive) { setProjects(items); setProjectsTerm(term) } }).catch(() => { if (alive) { setProjects([]); setGroupsFailed(true); setError('load') } }).finally(() => { if (alive) setGroupsLoading(false) })
    return () => { alive = false }
  }, [term, tables])
  const update = async (action: () => Promise<unknown>, creating = false) => {
    setBusy(true); setError('')
    try { await action(); await load(); if (term) setProjects(await api.projects(term)) } catch (cause) { setError(creating && (cause as { status?: number }).status === 409 ? 'space' : 'save') } finally { setBusy(false) }
  }
  const chosen = tables.find(item => item.id === selected)
  const currentProjects = projectsTerm === term ? projects : []
  const eligible = chosen ? eligibleGroups(currentProjects, chosen, term) : []
  const picked = currentProjects.find(item => item.id === project)
  const other = currentProjects.find(item => item.id === swapProject)
  const status = (table: LiveTable) => table.assignments.length > 1 ? 'shared' : table.assignments.length ? 'assigned' : 'free'
  const filters = ['all', 'assigned', 'free', 'shared'] as const
  const matches = (table: LiveTable) => (filter === 'all' || status(table) === filter) && (!query.trim() || [table.id, ...table.assignments.flatMap(a => [a.name, ...a.members.map(m => m.name)])].some(s => s.toLowerCase().includes(query.trim().toLowerCase())))
  const drop = (event: DragEvent) => {
    event.preventDefault()
    const shape = event.dataTransfer.getData('text/plain')
    if (!busy && (shape === 'RECT' || shape === 'ROUND')) void update(() => api.create(shape, capacity), true)
  }
  return <div className="page workshop-map-page">
    <PageHeader title={t('mapPage.title')} subtitle={t('mapPage.subtitle', { total: tables.length })} search={{ value: query, onChange: setQuery }} />
    {loading && <p>{text('Loading map…', 'جارٍ تحميل الخريطة…')}</p>}
    {error && <div role="alert">{error === 'space' ? text('No available space in the workshop.', 'لا توجد مساحة متاحة في الورشة.') : text('Unable to complete the request. Reload and try again.', 'تعذّر إكمال الطلب. أعد التحميل وحاول مجدداً.')} <button className="btn btn-ghost" onClick={() => void update(load)}>{text('Retry', 'إعادة المحاولة')}</button></div>}
    <div className="page-toolbar">
      <FilterChips label={t('mapPage.title')} value={filter} onChange={setFilter} options={filters.map(id => ({ id, label: t(`mapPage.filters.${id}`), count: id === 'all' ? tables.length : tables.filter(table => status(table) === id).length }))} />
      <MapLegend />
      <label>{text('Term', 'الفصل')} <select className="input" value={term} onChange={e => { setTerm(e.target.value); setProject(''); setSwapProject('') }}><option value="">{text('Select term', 'اختر الفصل')}</option>{terms.map(item => <option value={item.id} key={item.id}>{item.name} · {item.eligibleGroupCount} {text('groups', 'مجموعات')}</option>)}</select></label>
      <label>{text('Capacity', 'السعة')} <select className="input" value={capacity} onChange={e => setCapacity(Number(e.target.value))}><option value={1}>1</option><option value={2}>2</option></select></label>
      <button type="button" className="btn btn-ghost" draggable onDragStart={e => e.dataTransfer.setData('text/plain', 'RECT')} disabled={busy} onClick={() => void update(() => api.create('RECT', capacity), true)}>{text('Add rectangular table', 'إضافة طاولة مستطيلة')}</button>
      <button type="button" className="btn btn-ghost" draggable onDragStart={e => e.dataTransfer.setData('text/plain', 'ROUND')} disabled={busy} onClick={() => void update(() => api.create('ROUND', capacity), true)}>{text('Add circular table', 'إضافة طاولة دائرية')}</button>
      <button className="btn btn-ghost" disabled={!term || busy} onClick={() => void api.clearance(term).then(setClearance).catch(() => setError('load'))}>{text('Release all tables', 'تحرير جميع الطاولات')}</button>
    </div>
    <WorkshopPlanningSandbox />
    <label>{text('Spare group places', 'أماكن مجموعات احتياطية')} <input className="input" type="number" min={0} max={10} value={spareGroups} onChange={e => setSpareGroups(Math.min(10, Math.max(0, Number(e.target.value))))} /></label>
    <button className="btn btn-primary" disabled={!term || busy} onClick={() => { setBusy(true); setPlanError(''); void api.plan(term, capacity, spareGroups).then(setPlan).catch(() => setError('load')).finally(() => setBusy(false)) }}>{text('Suggest semester distribution', 'اقتراح توزيع الفصل')}</button>
    <div className="split-layout">
      <section className="panel map-panel map-panel-large" aria-label={t('map.title')} onDragOver={e => e.preventDefault()} onDrop={drop}>
        <LiveWorkshopFloor drawing={{width:1750,height:1050}} tables={tables} matches={matches} onSelect={id => { setSelected(id); setProject(''); setSwapProject('') }} />
      </section>
      <section className="panel list-panel"><ul className="table-list">{tables.filter(matches).map(table => <li key={table.id}><button type="button" onClick={() => setSelected(table.id)}><span className={`table-badge is-${table.shape === 'RECT' ? 'rect' : 'round'}`}>{table.id}</span><span className="table-list-text"><strong>{table.assignments.map(a => a.name).join(' · ') || text('Available', 'متاحة')}</strong><span>{text('Capacity', 'السعة')}: {table.capacity}</span></span></button></li>)}</ul></section>
    </div>
    <ManualWorkshopEditor tables={tables} onApplied={load}/>
    {chosen && <Modal title={t('table.title', { code: chosen.id })} onClose={() => setSelected(null)}>
      <div className="form-stack">
        <label>{text('Capacity', 'السعة')} <select className="input" value={chosen.capacity} disabled={busy} onChange={e => void update(() => api.capacity(chosen.id, Number(e.target.value)))}><option value={1}>1</option><option value={2}>2</option></select></label>
        <GroupSelector groups={eligible} value={project} onChange={setProject} loading={groupsLoading || (!!term && projectsTerm !== term && !groupsFailed)} failed={groupsFailed} ar={ar} />
        <button className="btn btn-primary" disabled={!picked || !eligible.some(item => item.id === picked.id) || picked.tableId === chosen.id || busy} onClick={() => picked && void update(() => api.assign(picked.id, chosen.id, picked.revision))}>{text('Assign or reassign', 'تخصيص أو إعادة تخصيص')}</button>
        <label>{text('Swap with group', 'تبديل مع مجموعة')} <select className="input" value={swapProject} onChange={e => setSwapProject(e.target.value)}><option value="">{text('Select a group', 'اختر مجموعة')}</option>{currentProjects.filter(item => item.tableId && item.id !== project).map(item => <option key={item.id} value={item.id}>{groupIdentifier(item)}</option>)}</select></label>
        <button className="btn btn-ghost" disabled={!picked?.tableId || !other?.tableId || busy} onClick={() => picked && other && void update(() => api.swap(picked.id, other.id, picked.revision, other.revision))}>{text('Swap tables', 'تبديل الطاولات')}</button>
        {chosen.assignments.map(item => <article className="team-card" key={item.projectId}><strong>{item.name}</strong><ul className="student-chips">{item.members.map(member => <li key={member.id}>{member.name}</li>)}</ul><button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => void update(() => api.release(item.projectId, item.revision))}>{text('Release', 'تحرير')}</button></article>)}
        <button className="btn btn-ghost" disabled={chosen.assignments.length > 0 || busy} onClick={() => void update(async () => { await api.remove(chosen.id); setSelected(null) })}>{text('Delete empty table', 'حذف الطاولة الفارغة')}</button>
      </div>
    </Modal>}
    {plan && <Modal size="lg" title={text('Semester distribution preview', 'معاينة توزيع الفصل')} onClose={() => !busy && setPlan(null)}>
      <div className="form-stack">
        <p>{terms.find(item => item.id === plan.options.termId)?.name} · {text('Groups', 'المجموعات')}: {plan.groupCount} · {text('Already assigned', 'موزعة سابقاً')}: {plan.existingAssignments}</p>
        <p>{text('Tables', 'الطاولات')}: {plan.currentTableCount} → {plan.proposedTableCount} · {text('Group capacity', 'سعة المجموعات')}: {plan.currentCapacity} → {plan.proposedCapacity}</p>
        <p>{text('Add', 'إضافة')}: {plan.additions.length} · {text('Remove empty tables', 'إزالة طاولات فارغة')}: {plan.removals.length} · {text('Spare places', 'أماكن احتياطية')}: {plan.spareGroups}</p>
        <p>{text('Existing assignments and other semesters stay unchanged. Space is estimated from the map, not measured floor dimensions. Verify the actual room before approval. No changes occur until you approve.', 'التوزيع الحالي وحجوزات الفصول الأخرى تبقى كما هي. المساحة تقديرية حسب الخريطة وليست أبعاداً واقعية مقاسة؛ تحقق من مساحة الورشة قبل الموافقة. لا يُطبّق شيء قبل موافقتك.')}</p>
        <div className="semester-plan-map"><LiveWorkshopFloor tables={plan.tables.map(table => ({ ...table, assignments: table.occupants.map(id => tables.flatMap(t => t.assignments).find(a => a.projectId === id) || { projectId: id, name: projects.find(p => p.id === id)?.name || id, projectNumber: null, termId: plan.options.termId, revision: -1, members: [] }) }))} matches={() => true} onSelect={() => {}} /></div>
        <ul>{plan.assignments.map(item => <li key={item.projectId}>{item.name} → {item.tableId}</li>)}</ul>
        {!!plan.removals.length && <p>{text('Empty tables to remove', 'الطاولات الفارغة المقترح إزالتها')}: {plan.removals.join(', ')}</p>}
        {!!plan.unplaced.length && <p role="alert">{text('Insufficient map space; application is blocked. Unplaced groups', 'المساحة المتاحة بالخريطة غير كافية؛ التطبيق متوقف. مجموعات بلا مكان')}: {plan.unplaced.length}</p>}
        {!!plan.spareShortfall && <p>{text('Requested spare places not available', 'أماكن احتياطية مطلوبة غير متاحة')}: {plan.spareShortfall}</p>}
        {planError && <p role="alert">{planError}</p>}
        <button className="btn btn-primary" disabled={busy || !!plan.unplaced.length || !!planError} onClick={() => { setBusy(true); void api.applyPlan(plan).then(async () => { setPlan(null); await load() }).catch(() => setPlanError(text('Could not apply; the map or groups may have changed. Close and preview again.', 'تعذّر التطبيق؛ قد تكون الخريطة أو المجموعات تغيرت. أغلق وأعد المعاينة.'))).finally(() => setBusy(false)) }}>{text('Approve and apply distribution', 'موافقة وتطبيق التوزيع')}</button>
      </div>
    </Modal>}
    {clearance && <Modal title={text('End-of-term clearance', 'إخلاء نهاية الفصل')} onClose={() => setClearance(null)}><div className="form-stack">{clearance.map(item => <article className="team-card" key={item.id}><strong>{item.name}</strong><p>{text('Outstanding', 'المستحق')}: {item.outstanding} · {text('Damaged', 'تالف')}: {item.damaged} · {text('Missing', 'مفقود')}: {item.missing}</p></article>)}<button className="btn btn-primary" disabled={busy || !clearance.length} onClick={() => void update(async () => { await api.releaseAll(term, clearance); setClearance(null) })}>{text('Confirm release', 'تأكيد التحرير')}</button></div></Modal>}
  </div>
}
