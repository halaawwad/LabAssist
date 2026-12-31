import type { LiveTable } from '../api/workshopTables'

export type TableSeat = { x: number; y: number; angle: number }
export type SeatingBounds = { left: number; top: number; right: number; bottom: number }

/** Drawing-space seating only: exclude chairs between joined tables and leave
 * room for opposing chairs. This does not determine approved group capacity. */
export function visibleTableSeats(table: LiveTable, tables: LiveTable[], bounds: SeatingBounds = { left: 20, top: 20, right: 1476, bottom: 934 }): TableSeat[] {
  const { cx, cy, w, h } = table.geometry
  const seats: TableSeat[] = []
  if (table.shape === 'ROUND') {
    for (let i = 0; i < 8; i++) {
      const radians = i * Math.PI / 4
      seats.push({ x: w / 2 + Math.sin(radians) * (w / 2 + 13), y: h / 2 - Math.cos(radians) * (h / 2 + 13), angle: i * 45 })
    }
  } else for (const fraction of Math.max(w, h) < 90 ? [0.5] : [0.32, 0.68]) {
    if (w >= h) seats.push({ x: w * fraction, y: -12, angle: 0 }, { x: w * fraction, y: h + 12, angle: 180 })
    else seats.push({ x: -12, y: h * fraction, angle: -90 }, { x: w + 12, y: h * fraction, angle: 90 })
  }
  return seats.filter(seat => {
    const x = cx - w / 2 + seat.x, y = cy - h / 2 + seat.y
    const halfSize = 31 // chair envelope plus space for an opposing chair
    if (x - 13 < bounds.left || x + 13 > bounds.right || y - 13 < bounds.top || y + 13 > bounds.bottom) return false
    return !tables.some(other => other.id !== table.id &&
      Math.abs(x - other.geometry.cx) < other.geometry.w / 2 + halfSize &&
      Math.abs(y - other.geometry.cy) < other.geometry.h / 2 + halfSize)
  })
}
