import { Armchair, Package, UserX, Users } from 'lucide-react'
import { tableStatus } from '../data/workshopTables'
import { useI18n } from '../i18n/i18nContext'
import { useWorkshop } from '../state/workshopContext'
import { apiMode } from '../../../../shared/auth/web-session'
import type { AttendanceDay } from '../../../../shared/contracts/workshop-attendance'
import type { LiveTable } from '../api/workshopTables'
import type { EquipmentGroup } from '../../../../shared/equipment/types'
import { equipmentSummary } from '../../../../shared/equipment/summary'

/** The four daily indicators: compact, no charts. */
export function SummaryStrip({ live, liveTables, equipment }: { live?: AttendanceDay | null; liveTables?: LiveTable[] | null; equipment?: EquipmentGroup[] | null }) {
  const { t } = useI18n()
  const { attendance, handover, tables: workshopTables } = useWorkshop()
  const statuses = Object.values(attendance)
  const assigned = workshopTables.filter((table) => tableStatus(table) !== 'free').length

  const tiles = [
    { id: 'present', icon: Users, value: apiMode(import.meta.env) ? live ? String(live.students.filter(s => s.status === 'PRESENT').length) : '—' : String(statuses.filter((status) => status === 'present').length), label: t('summary.present') },
    { id: 'absent', icon: UserX, value: apiMode(import.meta.env) ? live ? String(live.students.filter(s => s.status === 'ABSENT').length) : '—' : String(statuses.filter((status) => status === 'absent').length), label: t('summary.absent') },
    { id: 'tables', icon: Armchair, value: apiMode(import.meta.env) ? liveTables ? `${liveTables.filter(table => table.assignments.length > 0).length} / ${liveTables.length}` : '—' : `${assigned} / ${workshopTables.length}`, label: t('summary.tables') },
    { id: 'pending', icon: Package, value: apiMode(import.meta.env) ? equipment ? String(equipmentSummary(equipment).pending) : '—' : String(handover.filter((record) => !record.checked).length), label: t('summary.pending') },
  ]

  return (
    <section className="summary-strip" aria-label={t('summary.aria')}>
      {tiles.map((tile) => (
        <article className={`summary-tile tile-${tile.id}`} key={tile.id}>
          <span className="summary-icon" aria-hidden="true">
            <tile.icon size={28} strokeWidth={1.8} />
          </span>
          <div>
            <strong>{tile.value}</strong>
            <span>{tile.label}</span>
          </div>
        </article>
      ))}
    </section>
  )
}
