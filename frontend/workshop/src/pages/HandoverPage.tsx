import { useNavigate } from 'react-router-dom'
import { useCallback, useEffect, useState } from 'react'
import { PackageCheck } from 'lucide-react'
import { PageHeader } from '../components/PageHeader'
import { useI18n } from '../i18n/i18nContext'
import { webClient } from '../../../../shared/auth/web-session'
import { equipmentIllustrations } from '../../../../shared/equipment/illustrations'
import { equipmentNames, equipmentStatuses, type EquipmentGroup } from '../../../../shared/equipment/types'

export function HandoverPage() {
  const { language } = useI18n()
  const ar = language === 'ar'
  const tr = (en: string, arabic: string) => ar ? arabic : en
  const [groups, setGroups] = useState<EquipmentGroup[]>([])
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [busy, setBusy] = useState('')
  const [search, setSearch] = useState(''), [term, setTerm] = useState('all'), [status, setStatus] = useState('all')
  const navigate = useNavigate()
  const [recipients, setRecipients] = useState<Record<string, string>>({})
  const [selected, setSelected] = useState<Record<string, string[]>>({})
  const client = webClient(import.meta.env)
  const load = useCallback(async () => {
    setLoading(true); setError('')
    try { setGroups(await webClient(import.meta.env).authorizedRequest<EquipmentGroup[]>('/workshop-equipment')) }
    catch { setError(tr('Could not load equipment. Please retry.', 'تعذر تحميل المعدات. حاول مجدداً.')) }
    finally { setLoading(false) }
  }, [ar])
  useEffect(() => { void load() }, [load])
  const action = async (group: EquipmentGroup, kind: 'handover' | 'returns') => {
    const items = selected[group.id] ?? []
    if (!window.confirm(kind === 'handover' ? tr('Confirm handover of the three equipment items?', 'تأكيد تسليم المعدات الثلاث؟') : tr('Confirm return of selected equipment?', 'تأكيد إعادة المعدات المحددة؟'))) return
    setBusy(group.id); setError('')
    try {
      const { id: requestId } = await client.authorizedRequest<{ id: string }>('/workshop-equipment/request-id')
      await client.authorizedRequest(`/workshop-equipment/${group.id}/${kind}`, 'POST', { requestId, ...(kind === 'returns' ? { items } : {}) })
      setSelected(previous => ({ ...previous, [group.id]: [] })); await load()
    } catch { setError(tr('Could not save changes. Refresh and retry.', 'تعذر حفظ التغييرات. حدّث الصفحة وحاول مجدداً.')) }
    finally { setBusy('') }
  }
  const remind = async (group: EquipmentGroup) => {
    const studentId = recipients[group.id]
    if (!studentId) return
    setBusy(group.id); setError('')
    try {
      const chat = await client.authorizedRequest<{ id: string; outstanding: string[] }>('/messages/equipment-reminder', 'POST', { projectId: group.id, studentId })
      const draft = `Please return the following equipment to the workshop:\n${chat.outstanding.map(item => `- ${item}`).join('\n')}\nThank you.`
      navigate(`/messages?${new URLSearchParams({ chat: chat.id, draft }).toString()}`)
    } catch { setError(tr('Could not open the conversation. Please retry.', 'تعذر فتح المحادثة. حاول مجدداً.')) }
    finally { setBusy('') }
  }
  const terms = [...new Map(groups.map(g => [g.termId, g.termName])).entries()]
  const rows = groups.filter(g => (term === 'all' || g.termId === term) && (status === 'all' || g.status === status) && `${g.name} ${g.projectNumber ?? ''}`.toLowerCase().includes(search.toLowerCase()))
  return <div className="page" dir={ar ? 'rtl' : 'ltr'}>
    <PageHeader title={tr('Equipment & Returns', 'المعدات والإرجاع')} subtitle={tr('Track group equipment handover and returns.', 'متابعة تسليم معدات المجموعات وإعادتها.')} />
    <div className="page-toolbar">
      <input className="input" value={search} onChange={e => setSearch(e.target.value)} placeholder={tr('Search group', 'ابحث عن مجموعة')} aria-label={tr('Search group', 'ابحث عن مجموعة')} />
      <select className="input" value={term} onChange={e => setTerm(e.target.value)} aria-label={tr('Semester', 'الفصل')}><option value="all">{tr('All semesters', 'كل الفصول')}</option>{terms.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
      <select className="input" value={status} onChange={e => setStatus(e.target.value)} aria-label={tr('Status', 'الحالة')}><option value="all">{tr('All statuses', 'كل الحالات')}</option>{['NOT_ISSUED','ISSUED','PARTIALLY_RETURNED','FULLY_RETURNED'].map(value => <option key={value} value={value}>{equipmentStatuses[value][ar ? 1 : 0]}</option>)}</select>
    </div>
    {error && <div role="alert" className="panel">{error} <button className="btn btn-sm btn-ghost" onClick={() => void load()}>{tr('Retry', 'إعادة المحاولة')}</button></div>}
    {loading ? <p>{tr('Loading…', 'جارٍ التحميل…')}</p> : <section className="panel scroll-panel"><ul className="handover-list">
      {rows.map(group => <li className="handover-row" key={group.id}>
        <span className="team-code">{group.projectNumber || group.name}</span><div className="handover-main"><strong>{group.name}</strong><span className="person-meta">{group.termName} · {group.members.map(m => m.name).join('، ')}</span>
          {group.issuedAt && <span>{tr('Handed over', 'تاريخ التسليم')}: {new Date(group.issuedAt).toLocaleString(ar ? 'ar' : 'en')}</span>}
          <ul className="item-chips">{group.items.map(item => <li key={item.name} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {group.status !== 'NOT_ISSUED' && item.status === 'NOT_RETURNED' && <input type="checkbox" aria-label={`${tr('Select', 'اختر')} ${item.name}`} checked={(selected[group.id] ?? []).includes(item.name)} onChange={e => setSelected(prev => ({ ...prev, [group.id]: e.target.checked ? [...(prev[group.id] ?? []), item.name] : (prev[group.id] ?? []).filter(name => name !== item.name) }))} />}
            <img src={`data:image/svg+xml,${encodeURIComponent(equipmentIllustrations[item.name] ?? '')}`} width="40" height="40" alt="" />
            <span>{ar ? equipmentNames[item.name] : item.name} · <span style={{ color: item.status === 'RETURNED' ? '#287347' : item.status === 'NOT_RETURNED' ? '#b42318' : '#667085' }}>{equipmentStatuses[item.status][ar ? 1 : 0]}</span>{item.returnedAt && ` · ${new Date(item.returnedAt).toLocaleDateString(ar ? 'ar' : 'en')}`}</span>
          </li>)}</ul>{group.legacyRecords && <span role="alert">{tr('Legacy equipment records require review.', 'تتطلب سجلات المعدات السابقة مراجعة.')}</span>}</div>
        <div className="handover-state"><span className="tag tag-green">{equipmentStatuses[group.status][ar ? 1 : 0]}</span><span>{group.items.filter(i => i.status === 'RETURNED').length}/3</span></div>
        <div className="row-actions">{group.status !== 'NOT_ISSUED' && group.status !== 'FULLY_RETURNED' && <><select className="input" aria-label={tr('Reminder recipient', 'مستلم التذكير')} value={recipients[group.id] ?? ''} onChange={e => setRecipients(prev => ({ ...prev, [group.id]: e.target.value }))}><option value="">{tr('Select student', 'اختر طالباً')}</option>{group.members.filter(member => member.status === 'ACTIVE').map(member => <option key={member.id} value={member.id}>{member.name}</option>)}</select><button className="btn btn-sm btn-ghost" disabled={!!busy || !recipients[group.id]} onClick={() => void remind(group)}>{tr('Send Reminder', 'إرسال تذكير')}</button></>}{group.status === 'NOT_ISSUED' ? <button className="btn btn-sm btn-soft" disabled={!!busy || group.legacyRecords} onClick={() => void action(group, 'handover')}><PackageCheck size={15} />{tr('Hand Over Equipment', 'تسليم المعدات')}</button> : group.status !== 'FULLY_RETURNED' && <button className="btn btn-sm btn-soft" disabled={!!busy || !(selected[group.id]?.length)} onClick={() => void action(group, 'returns')}>{tr('Record return', 'تسجيل الإرجاع')}</button>}</div>
      </li>)}
    </ul>{!rows.length && <p className="empty-note">{tr('No groups found.', 'لا توجد مجموعات.')}</p>}</section>}
  </div>
}
