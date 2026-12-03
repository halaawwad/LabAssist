import { describe, expect, it } from 'vitest'
import { filterSupervisedStudents, supervisedStatusOn } from '../../../shared/attendance/filter'
import type { SupervisedAttendanceStudent } from '../../../shared/contracts/workshop-attendance'

const students: SupervisedAttendanceStudent[] = [
  { id: '1', name: 'Mona', universityNumber: '12345678', project: 'Sensor', termId: 't', termName: 'Term', days: [{ day: '2026-12-02', status: 'ABSENT' }] },
  { id: '2', name: 'Ali', universityNumber: '87654321', project: 'Robot', termId: 't', termName: 'Term', days: [] },
]

describe('assigned attendance filters', () => {
  it('treats dates without a confirmed decision as pending', () => {
    expect(supervisedStatusOn(students[0], '2026-12-03')).toBe('PENDING')
  })
  it('combines name, number, project and attendance filters without adding records', () => {
    expect(filterSupervisedStudents(students, '2026-12-02', '12345678', 'Sensor', 'ABSENT')).toEqual([students[0]])
    expect(filterSupervisedStudents(students, '2026-12-02', '', 'Sensor', 'PENDING')).toEqual([])
    expect(filterSupervisedStudents(students, '2026-12-02', ' ali ', 'all', 'PENDING')).toEqual([students[1]])
  })
})
