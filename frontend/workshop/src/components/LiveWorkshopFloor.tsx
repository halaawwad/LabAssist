import { useRef, type CSSProperties, type PointerEvent } from 'react'
import type { LiveTable } from '../api/workshopTables'
import room from '../assets/workshop-room-clean.png'
import { TableGroups } from './LiveTableDetails'
import { TableFurniture } from './TableFurniture'

export function LiveWorkshopFloor({ tables, matches = () => true, onSelect, onMove, diagnosticIds = [], diagnosticLinks = [], showCodes = false, floorProjects = [], drawing = { width: 1496, height: 954 } }: {
  diagnosticIds?:string[]; diagnosticLinks?:{from:string;to:string}[]; drawing?: { width: number; height: number }; tables: LiveTable[]; matches?: (table: LiveTable) => boolean; onSelect: (id: string) => void; onMove?: (id:string,cx:number,cy:number)=>void; showCodes?: boolean; floorProjects?: { group: number; geometry: LiveTable['geometry'] }[]
}) {
  const { width, height } = drawing
  const floorRef=useRef<HTMLDivElement>(null)
  const drag=useRef<{id:string;pointer:number;dx:number;dy:number;cx:number;cy:number;w:number;h:number}|null>(null)
  const suppressClick=useRef(false)
  const move=(e:PointerEvent<HTMLSpanElement>)=>{
    const d=drag.current,b=floorRef.current?.getBoundingClientRect();if(!d||d.pointer!==e.pointerId||!b||!onMove)return
    e.preventDefault();const cx=Math.max(d.w/2,Math.min(width-d.w/2,(e.clientX-b.left)/b.width*width-d.dx)),cy=Math.max(d.h/2,Math.min(height-d.h/2,(e.clientY-b.top)/b.height*height-d.dy))
    if(Math.abs(cx-d.cx)+Math.abs(cy-d.cy)>1)suppressClick.current=true
    onMove(d.id,cx,cy)
  }
  return <div className="floor-frame" style={{ '--floor-ratio': width / height } as CSSProperties}>
    <div ref={floorRef} className="floor live-workshop-floor" style={{ aspectRatio: `${width} / ${height}` }}>
      <svg className="live-workshop-texture" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true"><defs><pattern id="workshop-floor-texture" width="100" height="100" patternUnits="userSpaceOnUse"><image href={room} x="-600" y="-400" width="1496" height="954" /></pattern></defs><rect width={width} height={height} fill="url(#workshop-floor-texture)" /></svg>
      <img draggable={false} className="live-workshop-room" src={room} alt="" style={{ height: '100%' }} />
      {drawing.width !== 1496 && <svg viewBox={`0 0 ${width} ${height}`} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} aria-label="Room dimensions and two metre scale">
        <text x={width / 2} y={27} textAnchor="middle" fontSize="22" fill="#243b2e">{width / 70} m × {height / 70} m</text>
        <path d={`M ${width - 270} ${height - 38} h 140 m -140 -7 v 14 m 140 -14 v 14`} stroke="#243b2e" strokeWidth="3" />
        <text x={width - 200} y={height - 49} textAnchor="middle" fontSize="20" fill="#243b2e">2 m</text>
      </svg>}
      {!!floorProjects.length && <svg className="live-floor-projects" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">{floorProjects.map(p => <g key={p.group}><rect x={p.geometry.cx - p.geometry.w / 2} y={p.geometry.cy - p.geometry.h / 2} width={p.geometry.w} height={p.geometry.h} rx="3" fill="#b8cbd0" fillOpacity="0.6" stroke="#4e7e88" strokeWidth="2" strokeDasharray="5 4" /><text x={p.geometry.cx} y={p.geometry.cy} fontSize="15" textAnchor="middle" dominantBaseline="central">G{String(p.group).padStart(2, '0')}</text></g>)}</svg>}
      {!!diagnosticLinks.length&&<svg className="live-placement-links" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">{diagnosticLinks.map((link,i)=>{const a=tables.find(t=>t.id===link.from),b=tables.find(t=>t.id===link.to);return a&&b?<line key={i} x1={a.geometry.cx} y1={a.geometry.cy} x2={b.geometry.cx} y2={b.geometry.cy} stroke="#c93131" strokeWidth="5" strokeDasharray="9 5"/>:null})}</svg>}
      {tables.map(table => {
        const { cx, cy, w, h } = table.geometry
        return <button key={table.id} data-table-id={table.id} aria-invalid={diagnosticIds.includes(table.id)||undefined} type="button" title={table.assignments.map(a => a.name).filter(Boolean).join(', ')} className={`floor-table live-workshop-table ${table.proposed ? 'is-proposed-table' : ''} ${table.shape === 'ROUND' ? 'is-round' : ''} ${table.assignments.some(a => a.highlighted) ? 'is-highlighted' : ''} ${matches(table) ? '' : 'is-dimmed'} ${diagnosticIds.includes(table.id)?'is-placement-error':''}`} style={{ left: `${(cx - w / 2) / width * 100}%`, top: `${(cy - h / 2) / height * 100}%`, width: `${w / width * 100}%`, height: `${h / height * 100}%` }} onClick={e => {if(suppressClick.current){e.preventDefault();e.stopPropagation();suppressClick.current=false}else onSelect(table.id)}} aria-label={table.assignments.map(a => a.name).filter(Boolean).join(', ') || 'Workshop table'}>
          {onMove&&<span onPointerDown={e=>{if(e.button!==0)return;const b=floorRef.current?.getBoundingClientRect();if(!b)return;e.preventDefault();e.stopPropagation();suppressClick.current=false;drag.current={id:table.id,pointer:e.pointerId,dx:(e.clientX-b.left)/b.width*width-cx,dy:(e.clientY-b.top)/b.height*height-cy,cx,cy,w,h};e.currentTarget.setPointerCapture(e.pointerId);onSelect(table.id)}} onPointerMove={move} onPointerUp={e=>{if(drag.current?.pointer!==e.pointerId)return;drag.current=null;if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId)}} onLostPointerCapture={()=>{drag.current=null}} onPointerCancel={e=>{const d=drag.current;if(d?.pointer===e.pointerId){onMove(d.id,d.cx,d.cy);drag.current=null}}} onDragStart={e=>e.preventDefault()} className="manual-drag-handle" aria-label={`Move ${table.id}`} title="Drag to preview a new position">✥</span>}
          <TableFurniture table={table} tables={tables} /><TableGroups table={table} />{showCodes && <span className="floor-table-code">{table.displayCode || table.id}</span>}<span className={`floor-marker status-${table.analysisStatus === 'conditional' ? 'pending' : table.assignments.length > 1 ? 'shared' : table.assignments.length ? 'assigned' : 'free'}`} />
        </button>
      })}
    </div>
  </div>
}
