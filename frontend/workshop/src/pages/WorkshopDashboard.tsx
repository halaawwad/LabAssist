import { useWorkshop } from "../state/workshopContext";
import { useLiveAttendance } from '../hooks/useLiveAttendance'
import { apiMode, webClient } from '../../../../shared/auth/web-session'
import type { EquipmentGroup } from '../../../../shared/equipment/types'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Map as MapIcon } from 'lucide-react'
import { AttendancePanel } from '../components/AttendancePanel'
import { AvailabilityPanel } from '../components/AvailabilityPanel'
import { HandoverPanel } from '../components/HandoverPanel'
import { PageHeader } from '../components/PageHeader'
import { ReportPanel } from '../components/ReportPanel'
import { SummaryStrip } from '../components/SummaryStrip'
import { tableMatches } from '../components/tableSearch'
import { MapLegend, WorkshopFloor } from '../components/WorkshopFloor'
import { useI18n } from '../i18n/i18nContext'
import { useDialogs } from '../state/dialogContext'
import { workshopTablesApi, type LiveTable } from '../api/workshopTables'
import { LiveWorkshopFloor } from '../components/LiveWorkshopFloor'
import { AnnouncementAction } from '../components/AnnouncementAction'


export function WorkshopDashboard() {
  const { tables: workshopTables } = useWorkshop();
  const singleTables = workshopTables.filter(table => table.shape === "rect").length;
  const { t, tp, language } = useI18n()
  const navigate = useNavigate()
  const real = apiMode(import.meta.env)
  const [liveTables, setLiveTables] = useState<LiveTable[] | null>(null)
  const [mapError, setMapError] = useState(false)
  const [mapAttempt, setMapAttempt] = useState(0)
  const [equipment, setEquipment] = useState<EquipmentGroup[] | null>(null)
  const [equipmentError, setEquipmentError] = useState(false)
  const [equipmentAttempt, setEquipmentAttempt] = useState(0)
  useEffect(() => {
    if (!real) return
    let active = true
    const refresh = () => webClient(import.meta.env).authorizedRequest<EquipmentGroup[]>('/workshop-equipment').then(rows => { if (active) { setEquipment(rows); setEquipmentError(false) } }).catch(() => { if (active) { setEquipment(null); setEquipmentError(true) } })
    void refresh(); window.addEventListener('focus', refresh)
    return () => { active = false; window.removeEventListener('focus', refresh) }
  }, [real, equipmentAttempt])
  useEffect(() => {
    if (!real) return
    let active = true
    const refresh = () => workshopTablesApi.list().then(items => { if (active) { setLiveTables(items); setMapError(false) } }).catch(() => { if (active) { setLiveTables(null); setMapError(true) } })
    void refresh()
    window.addEventListener('focus', refresh)
    return () => { active = false; window.removeEventListener('focus', refresh) }
  }, [real, mapAttempt])
  const { openDialog } = useDialogs()
  const [query, setQuery] = useState('')
  const attendance = useLiveAttendance()
  const matches = query.trim() ? workshopTables.filter((table) => tableMatches(table, query)).length : null

  return (
    <div className="dashboard">
      <PageHeader title={t('dashboard.title')} subtitle={t('dashboard.subtitle')} search={{ value: query, onChange: setQuery }} />
      {real && <AnnouncementAction />}
      <SummaryStrip live={attendance.data} liveTables={liveTables} equipment={equipment} />

      <div className="dashboard-grid">
        <section className="panel map-panel" aria-labelledby="dash-map">
          <header className="map-header">
            <MapIcon size={28} strokeWidth={1.6} aria-hidden="true" />
            <div>
              <h2 id="dash-map">{t('map.title')}</h2>
              {!real && <p>{language === 'ar' ? 'معاينة محلية' : 'Local preview'}</p>}
              <p>
                {real ? (liveTables ? t('mapPage.subtitle', { total: liveTables.length }) : '') : matches === null
                  ? t('map.meta', {
                      total: workshopTables.length,
                      single: singleTables,
                      double: workshopTables.length - singleTables,
                    })
                  : matches > 0
                    ? tp('map.matches', matches)
                    : t('map.noMatches', { query: query.trim() })}
              </p>
            </div>
            <MapLegend />
          </header>
          {real ? mapError ? <p role="alert">{language === 'ar' ? 'تعذر تحميل الخريطة.' : 'Unable to load the map.'} <button className="btn btn-ghost" onClick={() => setMapAttempt(value => value + 1)}>{language === 'ar' ? 'إعادة المحاولة' : 'Retry'}</button></p> : liveTables ? <LiveWorkshopFloor tables={liveTables} matches={table => !query.trim() || [table.id, ...table.assignments.map(a => a.name)].some(value => value.toLowerCase().includes(query.trim().toLowerCase()))} onSelect={() => navigate('/map')} /> : <p role="status">{language === 'ar' ? 'جارٍ تحميل الخريطة…' : 'Loading map…'}</p> : <WorkshopFloor query={query} onSelect={(code) => openDialog({ type: 'table', code })} />}
        </section>

        <div className="side-stack">
          <AttendancePanel live={attendance.data} error={attendance.error} retry={attendance.retry} />
          <AvailabilityPanel />
          <HandoverPanel equipment={equipment} error={equipmentError} retry={() => setEquipmentAttempt(value => value + 1)} />
          <ReportPanel />
        </div>
      </div>
    </div>
  )
}
