import type { CSSProperties } from 'react'
import type { LiveTable } from '../api/workshopTables'
import room from '../assets/workshop-room-clean.png'
import { TableGroups } from './LiveTableDetails'
import { TableFurniture } from './TableFurniture'

export function LiveWorkshopFloor({ tables, matches = () => true, onSelect, onMove, diagnosticIds = [], diagnosticLinks = [], showCodes = false, floorProjects = [], drawing = { width: 1496, height: 954 } }: {
  diagnosticIds?:string[]; diagnosticLinks?:{from:string;to:string}[]; drawing?: { width: number; height: number }; tables: LiveTable[]; matches?: (table: LiveTable) => boolean; onSelect: (id: string) => void; onMove?: (id:string,cx:number,cy:number)=>void; showCodes?: boolean; floorProjects?: { group: number; geometry: LiveTable['geometry'] }[]
}) {
  const { width, height } = drawing
  return <div className="floor-frame" style={{ '--floor-ratio': width / height } as CSSProperties}>
    <div className="floor live-workshop-floor" style={{ aspectRatio: `${width} / ${height}` }} onDragOver={onMove?e=>e.preventDefault():undefined} onDrop={onMove?e=>{e.preventDefault();const id=e.dataTransfer.getData('application/labassist-table');if(!tables.some(t=>t.id===id))return;const b=e.currentTarget.getBoundingClientRect();onMove(id,(e.clientX-b.left)/b.width*width,(e.clientY-b.top)/b.height*height)}:undefined}>
      <svg className="live-workshop-texture" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true"><defs><pattern id="workshop-floor-texture" width="100" height="100" patternUnits="userSpaceOnUse"><image href={room} x="-600" y="-400" width="1496" height="954" /></pattern></defs><rect width={width} height={height} fill="url(#workshop-floor-texture)" /></svg>
      <img className="live-workshop-room" src={room} alt="" style={{ height: '100%' }} />
      {drawing.width !== 1496 && <svg viewBox={`0 0 ${width} ${height}`} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} aria-label="Room dimensions and two metre scale">
        <text x={width / 2} y={27} textAnchor="middle" fontSize="22" fill="#243b2e">{width / 70} m × {height / 70} m</text>
        <path d={`M ${width - 270} ${height - 38} h 140 m -140 -7 v 14 m 140 -14 v 14`} stroke="#243b2e" strokeWidth="3" />
        <text x={width - 200} y={height - 49} textAnchor="middle" fontSize="20" fill="#243b2e">2 m</text>
      </svg>}
      {!!floorProjects.length && <svg className="live-floor-projects" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">{floorProjects.map(p => <g key={p.group}><rect x={p.geometry.cx - p.geometry.w / 2} y={p.geometry.cy - p.geometry.h / 2} width={p.geometry.w} height={p.geometry.h} rx="3" fill="#b8cbd0" fillOpacity="0.6" stroke="#4e7e88" strokeWidth="2" strokeDasharray="5 4" /><text x={p.geometry.cx} y={p.geometry.cy} fontSize="15" textAnchor="middle" dominantBaseline="central">G{String(p.group).padStart(2, '0')}</text></g>)}</svg>}
      {!!diagnosticLinks.length&&<svg className="live-placement-links" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">{diagnosticLinks.map((link,i)=>{const a=tables.find(t=>t.id===link.from),b=tables.find(t=>t.id===link.to);return a&&b?<line key={i} x1={a.geometry.cx} y1={a.geometry.cy} x2={b.geometry.cx} y2={b.geometry.cy} stroke="#c93131" strokeWidth="5" strokeDasharray="9 5"/>:null})}</svg>}
      {tables.map(table => {
        const { cx, cy, w, h } = table.geometry
        return <button key={table.id} data-table-id={table.id} aria-invalid={diagnosticIds.includes(table.id)||undefined} type="button" title={table.assignments.map(a => a.name).filter(Boolean).join(', ')} className={`floor-table live-workshop-table ${table.proposed ? 'is-proposed-table' : ''} ${table.shape === 'ROUND' ? 'is-round' : ''} ${table.assignments.some(a => a.highlighted) ? 'is-highlighted' : ''} ${matches(table) ? '' : 'is-dimmed'} ${diagnosticIds.includes(table.id)?'is-placement-error':''}`} style={{ left: `${(cx - w / 2) / width * 100}%`, top: `${(cy - h / 2) / height * 100}%`, width: `${w / width * 100}%`, height: `${h / height * 100}%` }} onClick={() => onSelect(table.id)} aria-label={table.assignments.map(a => a.name).filter(Boolean).join(', ') || 'Workshop table'}>
          {onMove&&<span draggable onDragStart={e=>e.dataTransfer.setData('application/labassist-table',table.id)} className="manual-drag-handle" aria-label={`Move ${table.id}`} title="Drag to preview a new position">✥</span>}
          <TableFurniture table={table} tables={tables} /><TableGroups table={table} />{showCodes && <span className="floor-table-code">{table.displayCode || table.id}</span>}<span className={`floor-marker status-${table.analysisStatus === 'conditional' ? 'pending' : table.assignments.length > 1 ? 'shared' : table.assignments.length ? 'assigned' : 'free'}`} />
        </button>
      })}
    </div>
  </div>
}
