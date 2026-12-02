import { useCallback, useEffect, useRef, useState } from 'react'
import { webClient } from '../../../../shared/auth/web-session'
import type { AttendanceDay, AttendanceTerm, PersonalAttendanceDay, WorkshopAttendanceStatus } from '../../../../shared/contracts/workshop-attendance'
import { PageHeader } from '../components/PageHeader'
import { Avatar } from '../components/Avatar'
import { FilterChips } from '../components/FilterChips'
import { useI18n } from '../i18n/i18nContext'

export function AttendancePage() {
  const { language } = useI18n()
  const tr = (en: string, ar: string) => language === 'ar' ? ar : en
  const [terms, setTerms] = useState<AttendanceTerm[]>([])
  const [term, setTerm] = useState('')
  const [day, setDay] = useState(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Hebron', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()))
  const [data, setData] = useState<AttendanceDay | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState<{ student: string; days: PersonalAttendanceDay[] } | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'PRESENT' | 'ABSENT' | 'PENDING'>('all')
  const request = useRef<{ revision: number; id: string } | null>(null)
  const client = webClient(import.meta.env)
  const loadTerms = useCallback(async () => {
    setLoading(true); setError('')
    try { const result = await client.authorizedRequest<AttendanceTerm[]>('/workshop-attendance/terms'); setTerms(result); setTerm(current => current || result[0]?.id || '') }
    catch { setError(tr('Could not load semesters. Retry.', 'تعذر تحميل الفصول. أعد المحاولة.')) }
    finally { setLoading(false) }
  }, [client, language])
  const load = useCallback(async () => {
    if (!term) return
    setLoading(true); setError(''); setData(null)
    try { setData(await client.authorizedRequest<AttendanceDay>(`/workshop-attendance/day?termId=${encodeURIComponent(term)}&day=${encodeURIComponent(day)}`)) }
    catch { setError(tr('Could not load attendance. Choose a working day and retry.', 'تعذر تحميل الحضور. اختر يوم دوام وحاول مجدداً.')) }
    finally { setLoading(false) }
  }, [client, term, day, language])
  useEffect(() => { void loadTerms() }, [loadTerms])
  useEffect(() => { request.current = null; setHistory(null); void load() }, [load])
  async function showHistory(student: string) {
    setBusy(true); setError('')
    try { const days = await client.authorizedRequest<PersonalAttendanceDay[]>(`/workshop-attendance/history?termId=${encodeURIComponent(term)}&studentId=${encodeURIComponent(student)}`); setHistory({ student, days }) }
    catch { setError(tr('Could not load history. Retry.', 'تعذر تحميل السجل. أعد المحاولة.')) }
    finally { setBusy(false) }
  }
  async function mark(studentId: string, revision: number, status: WorkshopAttendanceStatus) {
    setBusy(true); setError('')
    try { await client.authorizedRequest('/workshop-attendance/record', 'POST', { termId: term, day, studentId, expectedRevision: revision, status }); request.current = null; await load() }
    catch { setError(tr('Could not save. Attendance may have changed; reload and retry.', 'تعذر الحفظ. قد تكون البيانات تغيرت؛ أعد التحميل وحاول مجدداً.')) }
    finally { setBusy(false) }
  }
  async function confirm() {
    if (!data) return
    request.current ??= { revision: data.revision, id: crypto.randomUUID() }
    setBusy(true); setError('')
    try { await client.authorizedRequest('/workshop-attendance/confirm', 'POST', { termId: term, day, expectedRevision: request.current.revision, requestId: request.current.id }); request.current = null; await load() }
    catch { setError(tr('Could not confirm. Retry, or reload if attendance changed.', 'تعذر التأكيد. حاول مجدداً أو أعد التحميل إذا تغير الحضور.')) }
    finally { setBusy(false) }
  }
  const visible = data?.students.filter(s => `${s.name} ${s.universityNumber} ${s.project ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()) && (filter === 'all' || (s.status ?? 'PENDING') === filter)) ?? []
  return <div className="page" dir={language === 'ar' ? 'rtl' : 'ltr'}>
    <PageHeader title={tr('Attendance', 'الحضور')} subtitle={tr('Record each student, then confirm the day.', 'سجّل حالة كل طالب ثم أكّد اليوم.')} search={{ value: query, onChange: setQuery }} />
    <div className="page-toolbar">
      <label>{tr('Semester', 'الفصل')} <select className="input" value={term} onChange={e => setTerm(e.target.value)}>{terms.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
      <label>{tr('Date', 'التاريخ')} <input className="input" type="date" value={day} onChange={e => setDay(e.target.value)} /></label>
      <button className="btn btn-ghost" onClick={() => term ? void load() : void loadTerms()}>{tr('Reload', 'إعادة التحميل')}</button>
      <FilterChips label={tr('Attendance status', 'حالة الحضور')} value={filter} onChange={setFilter} options={[{id:'all',label:tr('All','الكل')},{id:'PRESENT',label:tr('Present','حاضر')},{id:'ABSENT',label:tr('Absent','غائب')},{id:'PENDING',label:tr('Pending','قيد الانتظار')}]} />
    </div>
    {loading && <p role="status">{tr('Loading…', 'جارٍ التحميل…')}</p>}
    {error && <p role="alert">{error}</p>}
    {!loading && !terms.length && !error && <p>{tr('No active semester.', 'لا يوجد فصل حالي.')}</p>}
    {data && <section className="panel">
      <p>{tr('Present', 'حاضر')}: {data.students.filter(s => s.status === 'PRESENT').length} · {tr('Absent', 'غائب')}: {data.students.filter(s => s.status === 'ABSENT').length} · {tr('Pending', 'قيد الانتظار')}: {data.students.filter(s => !s.status).length}</p>
      <ul className="attendance-grid">{visible.map(s => <li className="person-row" key={s.id}>
        <Avatar name={s.name} />
        <div className="person-text"><strong>{s.name}</strong><span>{s.universityNumber} · {s.project || tr('No project', 'بلا مشروع')} · {tr('Semester absences', 'غياب الفصل')}: {s.absences}</span></div>
        <button className="btn btn-ghost" disabled={busy} onClick={() => void showHistory(s.id)}>{tr('History', 'السجل')}</button>
        <div className="presence-toggle" role="group" aria-label={s.name}>
          <button disabled={busy} aria-pressed={s.status === 'PRESENT'} onClick={() => void mark(s.id, s.revision, 'PRESENT')}>{tr('Present', 'حاضر')}</button>
          <button disabled={busy} aria-pressed={s.status === 'ABSENT'} onClick={() => void mark(s.id, s.revision, 'ABSENT')}>{tr('Absent', 'غائب')}</button>
        </div>
      </li>)}</ul>
      {history && <div><h3>{tr('Attendance history', 'سجل الحضور')} · {data.students.find(s => s.id === history.student)?.name}</h3>{history.days.length ? <ul>{history.days.map(item => <li key={item.day}>{item.day} · {item.status === 'PRESENT' ? tr('Present', 'حاضر') : tr('Absent', 'غائب')}</li>)}</ul> : <p>{tr('No recorded attendance.', 'لا يوجد حضور مسجل.')}</p>}</div>}
      {!data.students.length && <p>{tr('No enrolled students.', 'لا يوجد طلاب مسجلون.')}</p>}
      {!!data.students.length && !visible.length && <p className="empty-note">{tr('No matching students.', 'لا يوجد طلاب مطابقون.')}</p>}
      <button className="btn btn-primary" disabled={busy || data.students.some(s => !s.status) || data.confirmed} onClick={() => void confirm()}>{data.confirmed ? tr('Confirmed', 'تم التأكيد') : tr('Confirm attendance', 'تأكيد الحضور')}</button>
    </section>}
  </div>
}
