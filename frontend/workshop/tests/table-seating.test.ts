import { describe, expect, it } from 'vitest'
import { visibleTableSeats } from '../src/components/tableSeating'
import type { LiveTable } from '../src/api/workshopTables'
const table = (id: string, cx: number, cy: number, w = 140, h = 70): LiveTable => ({ id, shape: 'RECT', capacity: 2, assignments: [], geometry: { cx, cy, w, h } })
describe('joined table chair placement', () => {
  it('uses one chair per side on a small proposed bench instead of overlapping chairs', () => {
    const small = table('small', 400, 300, 56, 42)
    expect(visibleTableSeats(small, [small])).toHaveLength(2)
  })
  it('uses the metric station bounds instead of clipping to the old artwork size', () => {
    const a = table('metric', 1600, 500)
    expect(visibleTableSeats(a, [a], { left: 1500, top: 400, right: 1700, bottom: 600 })).toHaveLength(4)
    expect(visibleTableSeats(a, [a], { left: 1530, top: 465, right: 1670, bottom: 535 })).toHaveLength(0)
  })
  it('places chairs outside both long edges of an isolated table', () => {
    const a = table('a', 400, 300)
    expect(visibleTableSeats(a, [a])).toHaveLength(4)
  })
  it('removes all chairs from the seam of two joined rows', () => {
    const a = table('a', 400, 300), b = table('b', 400, 370)
    expect(visibleTableSeats(a, [a, b]).every(s => s.y < 0)).toBe(true)
    expect(visibleTableSeats(b, [a, b]).every(s => s.y > b.geometry.h)).toBe(true)
    expect(visibleTableSeats(a, [a, b])).toHaveLength(2)
  })
  it('keeps joined portrait tables seated at the outside edges', () => {
    const a = table('a', 400, 300, 70, 140), b = table('b', 470, 300, 70, 140)
    expect(visibleTableSeats(a, [a, b]).every(s => s.x < 0)).toBe(true)
    expect(visibleTableSeats(b, [a, b]).every(s => s.x > 70)).toBe(true)
  })
  it('restores facing chairs when tables move far enough apart', () => {
    const a = table('a', 400, 300), b = table('b', 400, 460)
    expect(visibleTableSeats(a, [a, b])).toHaveLength(4)
    expect(visibleTableSeats(b, [a, b])).toHaveLength(4)
  })
  it('handles round tables and prevents seating beyond the floor boundary', () => {
    const round = { ...table('round', 700, 500, 122, 122), shape: 'ROUND' as const }
    expect(visibleTableSeats(round, [round])).toHaveLength(8)
    const wall = table('wall', 200, 45)
    expect(visibleTableSeats(wall, [wall]).every(s => s.y > 70)).toBe(true)
  })
})
