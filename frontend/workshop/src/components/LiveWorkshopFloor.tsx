import type { CSSProperties } from 'react'
import type { LiveTable } from '../api/workshopTables'
import room from '../assets/workshop-room-clean.png'
import { TableGroups } from './LiveTableDetails'
import { TableFurniture } from './TableFurniture'

export function LiveWorkshopFloor({ tables, matches = () => true, onSelect, showCodes = false, floorProjects = [] }: {
  tables: LiveTable[]; matches?: (table: LiveTable) => boolean; onSelect: (id: string) => void; showCodes?: boolean; floorProjects?: { group: number; geometry: LiveTable['geometry'] }[]
}) {
  const height = 954
  return <div className="floor-frame" style={{ '--floor-ratio': 1496 / height } as CSSProperties}>
    <div className="floor live-workshop-floor" style={{ aspectRatio: `1496 / ${height}` }}>
      <svg className="live-workshop-texture" viewBox={`0 0 1496 ${height}`} preserveAspectRatio="none" aria-hidden="true"><defs><pattern id="workshop-floor-texture" width="100" height="100" patternUnits="userSpaceOnUse"><image href={room} x="-600" y="-400" width="1496" height="954" /></pattern></defs><rect width="1496" height={height} fill="url(#workshop-floor-texture)" /></svg>
      <img className="live-workshop-room" src={room} alt="" style={{ height: `${954 / height * 100}%` }} />
      {!!floorProjects.length && <svg className="live-floor-projects" viewBox={`0 0 1496 ${height}`} aria-hidden="true">{floorProjects.map(p => <g key={p.group}><rect x={p.geometry.cx - p.geometry.w / 2} y={p.geometry.cy - p.geometry.h / 2} width={p.geometry.w} height={p.geometry.h} rx="3" fill="#b8cbd0" fillOpacity="0.6" stroke="#4e7e88" strokeWidth="2" strokeDasharray="5 4" /><text x={p.geometry.cx} y={p.geometry.cy} fontSize="15" textAnchor="middle" dominantBaseline="central">G{String(p.group).padStart(2, '0')}</text></g>)}</svg>}
      {tables.map(table => {
        const { cx, cy, w, h } = table.geometry
        return <button key={table.id} data-table-id={table.id} type="button" title={table.assignments.map(a => a.name).filter(Boolean).join(', ')} className={`floor-table live-workshop-table ${table.proposed ? 'is-proposed-table' : ''} ${table.shape === 'ROUND' ? 'is-round' : ''} ${table.assignments.some(a => a.highlighted) ? 'is-highlighted' : ''} ${matches(table) ? '' : 'is-dimmed'}`} style={{ left: `${(cx - w / 2) / 1496 * 100}%`, top: `${(cy - h / 2) / height * 100}%`, width: `${w / 1496 * 100}%`, height: `${h / height * 100}%` }} onClick={() => onSelect(table.id)} aria-label={table.assignments.map(a => a.name).filter(Boolean).join(', ') || 'Workshop table'}>
          <TableFurniture table={table} tables={tables} /><TableGroups table={table} />{showCodes && <span className="floor-table-code">{table.displayCode || table.id}</span>}<span className={`floor-marker status-${table.analysisStatus === 'conditional' ? 'pending' : table.assignments.length > 1 ? 'shared' : table.assignments.length ? 'assigned' : 'free'}`} />
        </button>
      })}
    </div>
  </div>
}
