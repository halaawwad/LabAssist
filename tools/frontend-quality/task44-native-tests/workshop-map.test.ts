import { describe, expect, it } from 'vitest'
import { tableHighlighted, visibleAssignments } from '../../../mobile/src/features/workshop/tableModel'
import { groupNotifications, notificationMapTarget } from '../../../mobile/src/features/shared/notificationModel'

describe('workshop map and notification behavior', () => {
  it('hides redacted groups and highlights only individually authorized assignments', () => {
    const rows = [{ projectId: 'mine', highlighted: true }, { projectId: null, highlighted: false }]
    expect(visibleAssignments(rows)).toEqual([rows[0]])
    expect(tableHighlighted(rows)).toBe(true)
    expect(tableHighlighted([rows[1]])).toBe(false)
    expect(tableHighlighted([])).toBe(false)
  })

  it('routes both old and unread student table notices to the current map only', () => {
    expect(notificationMapTarget('table', 'STUDENT')).toBe('/native/student/map')
    expect(notificationMapTarget('table', 'SUPERVISOR')).toBeNull()
    expect(notificationMapTarget(null, 'STUDENT')).toBeNull()
    expect(notificationMapTarget('attendance', 'STUDENT')).toBeNull()
    expect(notificationMapTarget('table', undefined)).toBeNull()
  })

  it('sorts inbox items and filters read notifications without mutating the input', () => {
    const rows = [
      { id: 'old', kind: 'notice', body: null, category: 'table', createdAt: '2026-01-01', readAt: null },
      { id: 'read', kind: 'notice', body: null, category: 'table', createdAt: '2026-01-03', readAt: '2026-01-04' },
      { id: 'new', kind: 'notice', body: null, category: 'table', createdAt: '2026-01-02', readAt: null },
    ]
    const result = groupNotifications(rows, 'all')
    expect(result.unread.map(row => row.id)).toEqual(['new', 'old'])
    expect(result.earlier.map(row => row.id)).toEqual(['read'])
    expect(groupNotifications(rows, 'unread').earlier).toEqual([])
    expect(rows.map(row => row.id)).toEqual(['old', 'read', 'new'])
  })
})
