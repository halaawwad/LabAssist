import { useEffect, useState } from 'react'
import { webClient } from '../auth/web-session'
import { LiveWorkshopFloor } from '../../frontend/workshop/src/components/LiveWorkshopFloor'
import type { LiveTable } from '../../frontend/workshop/src/api/workshopTables'
import './workshop-map-viewer.css'

type Environment = Parameters<typeof webClient>[0]

export function WorkshopMapViewer({ env, onClose, ar = false }: { env: Environment; onClose: () => void; ar?: boolean }) {
  const [tables, setTables] = useState<LiveTable[] | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [onClose])
  useEffect(() => {
    let active = true
    const refresh = () => webClient(env).authorizedRequest<LiveTable[]>('/workshop-tables')
      .then(data => { if (active) { setTables(data); setError(false) } })
      .catch(() => { if (active) setError(true) })
    void refresh()
    const timer = window.setInterval(refresh, 15000)
    window.addEventListener('focus', refresh)
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('focus', refresh) }
  }, [env, attempt])
  const selectedTable = tables?.find(table => table.id === selected)
  return <div className="workshop-viewer-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <section className="workshop-viewer" role="dialog" aria-modal="true" aria-label={ar ? 'خريطة الورشة' : 'Workshop map'} dir={ar ? 'rtl' : 'ltr'}>
      <header><h2>{ar ? 'خريطة الورشة' : 'Workshop map'}</h2><button type="button" onClick={onClose} aria-label={ar ? 'إغلاق' : 'Close'}>×</button></header>
      <p>{ar ? 'الطاولات المميزة تخصك.' : 'Highlighted tables are yours.'}</p>
      {error && <p role="alert">{ar ? 'تعذر تحميل الخريطة.' : 'Could not load the map.'} <button type="button" onClick={() => setAttempt(value => value + 1)}>{ar ? 'إعادة المحاولة' : 'Retry'}</button></p>}
      {!tables && !error && <p role="status">{ar ? 'جارٍ تحميل الخريطة…' : 'Loading map…'}</p>}
      {tables && <LiveWorkshopFloor tables={tables} onSelect={setSelected} />}
      {selectedTable && <section className="workshop-viewer-details" aria-live="polite">
        {selectedTable.assignments.filter(group => group.projectId !== null).map(group => <article key={group.projectId}><strong>{group.projectNumber || group.name}</strong><ul>{group.members.map(member => <li key={member.id}>{member.name}</li>)}</ul></article>)}
        {!selectedTable.assignments.length && <p>{ar ? 'طاولة متاحة' : 'Available table'}</p>}
      </section>}
    </section>
  </div>
}
