import type { CSSProperties } from 'react'
import type { LiveTable } from '../api/workshopTables'
import room from '../assets/workshop-room-clean.png'
import rect from '../assets/workshop-table-rect.png'
import round from '../assets/workshop-table-round.png'
import { TableGroups } from './LiveTableDetails'

export function LiveWorkshopFloor({ tables, matches = () => true, onSelect }: {
  tables: LiveTable[]; matches?: (table: LiveTable) => boolean; onSelect: (id: string) => void
}) {
  const height = 954
  return <div className="floor-frame" style={{ '--floor-ratio': 1496 / height } as CSSProperties}>
    <div className="floor live-workshop-floor" style={{ aspectRatio: `1496 / ${height}` }}>
      <svg className="live-workshop-texture" viewBox={`0 0 1496 ${height}`} preserveAspectRatio="none" aria-hidden="true"><defs><pattern id="workshop-floor-texture" width="100" height="100" patternUnits="userSpaceOnUse"><image href={room} x="-600" y="-400" width="1496" height="954" /></pattern></defs><rect width="1496" height={height} fill="url(#workshop-floor-texture)" /></svg>
      <img className="live-workshop-room" src={room} alt="" style={{ height: `${954 / height * 100}%` }} />
      {tables.map(table => {
        const { cx, cy, w, h } = table.geometry
        return <button key={table.id} type="button" title={table.assignments.map(a => a.name).filter(Boolean).join(', ')} className={`floor-table live-workshop-table ${table.shape === 'ROUND' ? 'is-round' : ''} ${table.assignments.some(a => a.highlighted) ? 'is-highlighted' : ''} ${matches(table) ? '' : 'is-dimmed'}`} style={{ left: `${(cx - w / 2) / 1496 * 100}%`, top: `${(cy - h / 2) / height * 100}%`, width: `${w / 1496 * 100}%`, height: `${h / height * 100}%` }} onClick={() => onSelect(table.id)} aria-label={table.assignments.map(a => a.name).filter(Boolean).join(', ') || 'Workshop table'}>
          <img src={table.shape === 'ROUND' ? round : rect} alt="" className={table.shape === 'RECT' && h > w ? 'portrait' : ''} /><TableGroups table={table} /><span className={`floor-marker status-${table.assignments.length > 1 ? 'shared' : table.assignments.length ? 'assigned' : 'free'}`} />
        </button>
      })}
    </div>
  </div>
}
