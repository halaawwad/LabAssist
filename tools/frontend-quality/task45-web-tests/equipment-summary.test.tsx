import { expect, it } from 'vitest'
import { equipmentSummary } from '../../../shared/equipment/summary'

it('counts issued, fully returned and outstanding kits, excluding unissued groups', () => {
  expect(equipmentSummary([{ status: 'NOT_ISSUED' }, { status: 'ISSUED' }, { status: 'PARTIALLY_RETURNED' }, { status: 'FULLY_RETURNED' }])).toEqual({ issued: 3, returned: 1, pending: 2 })
  expect(equipmentSummary([])).toEqual({ issued: 0, returned: 0, pending: 0 })
})
