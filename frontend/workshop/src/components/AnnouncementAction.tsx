import { useEffect, useRef, useState } from 'react'
import { Megaphone } from 'lucide-react'
import { webClient } from '../../../../shared/auth/web-session'
import { useI18n } from '../i18n/i18nContext'

type Group = { id: string; name: string; projectNumber: string | null; termId: string; termName: string }
type Audience = 'STUDENTS' | 'STUDENTS_AND_SUPERVISORS' | 'GROUP'
type Priority = 'URGENT' | 'IMPORTANT' | 'NORMAL'

export function AnnouncementAction() {
  const { language, dir } = useI18n()
  const ar = language === 'ar'
  const text = (en: string, arabic: string) => ar ? arabic : en
  const [open, setOpen] = useState(false), [groups, setGroups] = useState<Group[]>([])
  const [term, setTerm] = useState(''), [group, setGroup] = useState('')
  const [title, setTitle] = useState(''), [message, setMessage] = useState('')
  const [audience, setAudience] = useState<Audience>('STUDENTS'), [priority, setPriority] = useState<Priority>('NORMAL')
  const [busy, setBusy] = useState(false), [confirm, setConfirm] = useState(false), [error, setError] = useState(''), [attempt, setAttempt] = useState(0)
  const requestId = useRef('')
  useEffect(() => {
    if (!open) { requestId.current = ''; return }
    let active = true
    setError('')
    const client = webClient(import.meta.env)
    Promise.all([client.authorizedRequest<Group[]>('/workshop-announcements/groups'), requestId.current ? Promise.resolve({ id: requestId.current }) : client.authorizedRequest<{ id: string }>('/workshop-announcements/request-id')]).then(([rows, request]) => {
      if (active) { requestId.current = request.id; setGroups(rows); setTerm(rows[0]?.termId ?? '') }
    }).catch(() => { if (active) setError(text('Could not load eligible groups.', 'تعذر تحميل المجموعات المؤهلة.')) })
    return () => { active = false }
  }, [open, attempt, language])
  const terms = [...new Map(groups.map(item => [item.termId, item.termName])).entries()]
  const eligible = groups.filter(item => item.termId === term)
  const send = async () => {
    setBusy(true); setError('')
    try {
      await webClient(import.meta.env).authorizedRequest('/workshop-announcements', 'POST', { requestId: requestId.current, termId: term, audience, ...(audience === 'GROUP' ? { groupId: group } : {}), title, message, priority })
      window.dispatchEvent(new Event('workshop-announcements-changed'));
      setOpen(false); setConfirm(false); setTitle(''); setMessage('')
    } catch { setError(text('Could not send the announcement. Please retry.', 'تعذر إرسال الإعلان. يرجى المحاولة مجدداً.')); setConfirm(false) }
    finally { setBusy(false) }
  }
  return <>
    <button className="btn btn-primary" type="button" onClick={() => setOpen(true)}><Megaphone size={16} /> {text('Send announcement', 'إرسال إعلان')}</button>
    {open && <div className="modal-backdrop"><section className="modal-panel modal-md" role="dialog" aria-modal="true" aria-label={text('Send announcement', 'إرسال إعلان')} dir={dir}>
      <header className="modal-header"><h2>{text('Send announcement', 'إرسال إعلان')}</h2><button className="modal-close" onClick={() => { setOpen(false); setConfirm(false) }} aria-label={text('Close', 'إغلاق')}>×</button></header>
      <div className="modal-body">
        {error && <p role="alert">{error} <button className="btn btn-ghost" onClick={() => setAttempt(value => value + 1)}>{text('Retry', 'إعادة المحاولة')}</button></p>}
        {!groups.length && !error && <p>{text('No eligible groups for the current term.', 'لا توجد مجموعات مؤهلة للفصل الحالي.')}</p>}
        <label>{text('Academic term', 'الفصل الدراسي')}<select className="input" value={term} onChange={event => { setTerm(event.target.value); setGroup('') }}>{terms.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        <label>{text('Title', 'العنوان')}<input className="input" value={title} maxLength={150} onChange={event => setTitle(event.target.value)} /></label>
        <label>{text('Message', 'الرسالة')}<textarea className="input" value={message} maxLength={5000} onChange={event => setMessage(event.target.value)} /></label>
        <label>{text('Recipients', 'المستلمون')}<select className="input" value={audience} onChange={event => setAudience(event.target.value as Audience)}><option value="STUDENTS">{text('All students', 'جميع الطلاب')}</option><option value="STUDENTS_AND_SUPERVISORS">{text('All students & supervisors', 'جميع الطلاب والمشرفين')}</option><option value="GROUP">{text('Specific group', 'مجموعة محددة')}</option></select></label>
        {audience === 'GROUP' && <label>{text('Group', 'المجموعة')}<select className="input" value={group} onChange={event => setGroup(event.target.value)}><option value="">{text('Select a group', 'اختر مجموعة')}</option>{eligible.map(item => <option key={item.id} value={item.id}>{item.projectNumber || item.name}</option>)}</select></label>}
        <label>{text('Priority', 'الأولوية')}<select className="input" value={priority} onChange={event => setPriority(event.target.value as Priority)}><option value="URGENT">{text('Urgent', 'عاجل')}</option><option value="IMPORTANT">{text('Important', 'مهم')}</option><option value="NORMAL">{text('Normal', 'عادي')}</option></select></label>
        {confirm && <p>{text('Send this announcement to the selected recipients?', 'إرسال هذا الإعلان إلى المستلمين المحددين؟')}</p>}
      </div>
      <footer className="modal-footer"><button className="btn btn-ghost" onClick={() => { setOpen(false); setConfirm(false) }}>{text('Cancel', 'إلغاء')}</button><button className="btn btn-primary" disabled={busy || !requestId.current || !term || !title.trim() || !message.trim() || (audience === 'GROUP' && !group)} onClick={() => confirm ? void send() : setConfirm(true)}>{confirm ? text('Confirm send', 'تأكيد الإرسال') : text('Send', 'إرسال')}</button></footer>
    </section></div>}
  </>
}
