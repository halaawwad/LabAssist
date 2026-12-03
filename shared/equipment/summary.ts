import type { EquipmentGroup } from './types'

export function equipmentSummary(groups: Pick<EquipmentGroup, 'status'>[]) {
  const issued = groups.filter(group => group.status !== 'NOT_ISSUED').length
  const returned = groups.filter(group => group.status === 'FULLY_RETURNED').length
  return { issued, returned, pending: issued - returned }
}
