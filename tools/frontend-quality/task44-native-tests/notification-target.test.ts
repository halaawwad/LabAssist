import { expect, it } from 'vitest'
import { notificationTarget } from '../../../mobile/src/features/shared/notificationModel'

it('routes meeting and Learning Hub notifications only to eligible roles', () => {
  expect(notificationTarget({ kind: 'MEETING_CREATED', category: null }, 'STUDENT')).toBe('/native/student/meetings')
  expect(notificationTarget({ kind: 'MEETING_CREATED', category: null }, 'SUPERVISOR')).toBe('/native/supervisor/meetings')
  expect(notificationTarget({ kind: 'MEETING_CREATED', category: null }, 'WORKSHOP')).toBeNull()
  expect(notificationTarget({ kind: 'LEARNING_HUB', category: null }, 'STUDENT')).toBe('/native/student/learning')
  expect(notificationTarget({ kind: 'LEARNING_HUB', category: null }, 'SUPERVISOR')).toBeNull()
  expect(notificationTarget({ kind: 'OTHER', category: 'table' }, 'STUDENT')).toBe('/native/student/map')
})
