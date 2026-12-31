import { useId, type CSSProperties } from 'react'
import type { LiveTable } from '../api/workshopTables'
import rect from '../assets/workshop-table-rect.png'
import { visibleTableSeats, type SeatingBounds } from './tableSeating'

/** Reuse the existing wood/chair artwork as independently positioned SVG parts. */
export function TableFurniture({ table, tables, bounds, placement }: { table: LiveTable; tables: LiveTable[]; bounds?: SeatingBounds; placement?: { x: number; y: number; width: number; height: number } }) {
  const clip = useId().replace(/:/g, '')
  const { w, h } = table.geometry
  const portrait = h > w
  return <svg className="live-furniture-art" aria-hidden="true" x={placement?.x} y={placement?.y} width={placement?.width} height={placement?.height} viewBox={`-35 -35 ${w + 70} ${h + 70}`} style={placement ? { pointerEvents: 'none', overflow: 'visible' } : { position: 'absolute', pointerEvents: 'none', overflow: 'visible', left: `${-35 / w * 100}%`, top: `${-35 / h * 100}%`, width: `${(w + 70) / w * 100}%`, height: `${(h + 70) / h * 100}%` } as CSSProperties}>
    {visibleTableSeats(table, tables, bounds).map((seat, index) => <g data-table-seat={index} key={index} transform={`translate(${seat.x} ${seat.y}) rotate(${seat.angle})`}>
      <svg x={-13} y={-11} width={26} height={22} viewBox="480 70 350 195" preserveAspectRatio="none"><image href={rect} width={1784} height={882} /></svg>
    </g>)}
    <defs><clipPath id={clip}>{table.shape === 'ROUND' ? <ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} /> : <rect width={w} height={h} rx={2} />}</clipPath></defs>
    <g clipPath={`url(#${clip})`}>
      <g transform={portrait ? `translate(${w} 0) rotate(90)` : undefined}>
        <svg width={portrait ? h : w} height={portrait ? w : h} viewBox="180 260 1430 570" preserveAspectRatio="none"><image href={rect} width={1784} height={882} /></svg>
      </g>
    </g>
  </svg>
}
