import { useId, useState } from 'react'
import type { LiveTable, MetricPlan } from '../api/workshopTables'
import { useI18n } from '../i18n/i18nContext'
import room from '../assets/workshop-room-clean.png'
import { TableFurniture } from './TableFurniture'

// Same 70 drawing units/metre as the original 140x70 artwork for a 2x1m bench.
const scale = 70
export function metricFurnitureTables(plan: MetricPlan): LiveTable[] {
  return plan.placements.map((p, i) => ({ id: p.fixedId || `metric-new-${i}`, shape: 'RECT', capacity: Math.max(1, p.groups.length), assignments: [],
    geometry: { cx: (p.x + p.table.x + p.table.width / 2) * scale, cy: (p.y + p.table.y + p.table.depth / 2) * scale, w: p.table.width * scale, h: p.table.depth * scale } }))
}

export function MetricFurnitureFloor({ plan }: { plan: MetricPlan }) {
  const { language } = useI18n()
  const ar = language === 'ar'
  const [spaces, setSpaces] = useState(false)
  const texture = useId().replace(/:/g, '')
  const o = plan.options, tables = metricFurnitureTables(plan)
  const obstacles = [...tables]
  plan.placements.forEach((p, i) => {
    const r = p.project, t = p.table
    if (r && !(r.x >= t.x && r.y >= t.y && r.x + r.width <= t.x + t.width + 1e-8 && r.y + r.depth <= t.y + t.depth + 1e-8)) {
      obstacles.push({ id: `metric-floor-project-${i}`, shape: 'RECT', capacity: 1, assignments: [],
        geometry: { cx: (p.x + r.x + r.width / 2) * scale, cy: (p.y + r.y + r.depth / 2) * scale, w: r.width * scale, h: r.depth * scale } })
    }
  })
  return <div className="metric-furniture-preview">
    <label><input type="checkbox" checked={spaces} onChange={e => setSpaces(e.target.checked)} /> {ar ? 'إظهار الممرات وفراغ العمل' : 'Show aisles and working clearances'}</label>
    <svg className="metric-floor" role="img" aria-label={ar ? 'توزيع الطاولات والكراسي حسب الأبعاد' : 'Workshop tables and chairs at calculated dimensions'} viewBox={`0 0 ${o.roomWidth} ${o.roomDepth}`}>
      <defs><pattern id={texture} width={100 / scale} height={100 / scale} patternUnits="userSpaceOnUse"><image href={room} x={-600 / scale} y={-400 / scale} width={1496 / scale} height={954 / scale} /></pattern></defs>
      <rect width={o.roomWidth} height={o.roomDepth} fill={`url(#${texture})`} />
      <image href={room} width={o.roomWidth} height={o.roomDepth} preserveAspectRatio="none" />
      <rect x={o.wallMargin} y={o.wallMargin} width={Math.max(0, o.roomWidth - o.wallMargin * 2)} height={Math.max(0, o.roomDepth - o.wallMargin * 2 - o.serviceDepth)} fill={`url(#${texture})`} />
      {spaces && <g data-metric-clearances="true">
        <rect x={o.wallMargin} y={o.wallMargin} width={o.aisle} height={Math.max(0, o.roomDepth - o.wallMargin * 2 - o.serviceDepth)} fill="#8fc6df" opacity="0.4" />
        <rect x={o.wallMargin} y={o.wallMargin} width={Math.max(0, o.roomWidth - o.wallMargin * 2)} height={o.aisle} fill="#8fc6df" opacity="0.4" />
        <rect x={o.wallMargin} y={Math.max(0, o.roomDepth - o.wallMargin - o.serviceDepth)} width={Math.max(0, o.roomWidth - o.wallMargin * 2)} height={Math.min(o.serviceDepth, o.roomDepth)} fill="#6b7565" opacity="0.25" />
      </g>}
      {plan.placements.map((p, i) => {
        const x = p.x + p.table.x, y = p.y + p.table.y, labels = p.groups.length ? p.groups.map(n => `#${n}`) : ['—']
        const font = Math.min(0.32, p.table.width / 3.4, p.table.depth / (labels.length * 1.25))
        return <g key={tables[i].id} data-metric-station={i} data-fixed-table={p.fixedId || undefined} data-table-length={p.tableWidth} data-table-depth={p.tableDepth}>
          <title>{p.fixedId ? `${p.fixedId} · 2 × 1 m` : `${p.tableWidth} × ${p.tableDepth} m`}</title>
          {spaces && <g>
            <rect x={p.x} y={p.y} width={p.width} height={p.depth} rx="0.06" fill="#b9d09d" fillOpacity="0.18" stroke="#708763" strokeWidth="0.03" strokeDasharray="0.12 0.1" />
            {p.project && <rect x={p.x + p.project.x} y={p.y + p.project.y} width={p.project.width} height={p.project.depth} fill="none" stroke="#477f94" strokeWidth="0.035" strokeDasharray="0.1 0.08" />}
          </g>}
          <TableFurniture table={tables[i]} tables={obstacles}
            bounds={{ left: p.x * scale, top: p.y * scale, right: (p.x + p.width) * scale, bottom: (p.y + p.depth) * scale }}
            placement={{ x: x - 35 / scale, y: y - 35 / scale, width: p.table.width + 70 / scale, height: p.table.depth + 70 / scale }} />
          {p.smaller && <rect data-smaller-proposal="true" x={x - 0.035} y={y - 0.035} width={p.table.width + 0.07} height={p.table.depth + 0.07} rx="0.04" fill="none" stroke="#875aaf" strokeWidth="0.055" />}
          <text x={x + p.table.width / 2} y={y + p.table.depth / 2 - (labels.length - 1) * font * 0.55} textAnchor="middle" dominantBaseline="central" fontSize={font} fontWeight="600" fill="#1f2b1c">
            {labels.map((label, index) => <tspan key={label} x={x + p.table.width / 2} dy={index ? font * 1.1 : 0}>{label}</tspan>)}
          </text>
        </g>
      })}
    </svg>
  </div>
}
