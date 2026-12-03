import { ChevronRight, Package } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useI18n } from '../i18n/i18nContext'
import { useWorkshop } from '../state/workshopContext'
import { Panel } from './Panel'
import { apiMode } from '../../../../shared/auth/web-session'
import type { EquipmentGroup } from '../../../../shared/equipment/types'
import { equipmentSummary } from '../../../../shared/equipment/summary'

export function HandoverPanel({ equipment, error, retry }: { equipment?: EquipmentGroup[] | null; error?: boolean; retry?: () => void }) {
  const { t } = useI18n()
  const { handover } = useWorkshop()
  const checked = handover.filter((record) => record.checked).length
  const real = apiMode(import.meta.env)
  const summary = equipment ? equipmentSummary(equipment) : null

  const tiles = [
    { id: 'given', value: real ? summary?.issued ?? '—' : handover.length, label: t('handover.given') },
    { id: 'checked', value: real ? summary?.returned ?? '—' : checked, label: t('handover.checked') },
    { id: 'pending', value: real ? summary?.pending ?? '—' : handover.length - checked, label: t('handover.pending') },
  ]

  return (
    <Panel
      icon={Package}
      title={t('handover.title')}
      titleId="dash-handover"
      action={
        <Link className="icon-link" to="/handover" aria-label={t('handover.title')}>
          <ChevronRight size={20} className="flip-rtl" />
        </Link>
      }
    >
      <div className="mini-stats">
        {tiles.map((tile) => (
          <Link className={`mini-stat mini-${tile.id}`} key={tile.id} to={tile.id === 'pending' ? '/handover?view=pending' : '/handover'}>
            <strong>{tile.value}</strong>
            <span>{tile.label}</span>
          </Link>
        ))}
      </div>
      {error && <button type="button" onClick={retry}>Retry</button>}
    </Panel>
  )
}
