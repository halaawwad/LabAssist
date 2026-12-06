import React from 'react'
import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
vi.mock('react-router-dom', () => ({ Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }))
vi.mock('lucide-react', () => ({ Package: () => null, ChevronRight: () => null }))
vi.mock('../../../shared/auth/web-session', () => ({ apiMode: () => true }))
vi.mock('../../../frontend/workshop/src/i18n/i18nContext', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
vi.mock('../../../frontend/workshop/src/state/workshopContext', () => ({ useWorkshop: () => ({ handover: Array(25).fill({ checked: true }) }) }))
vi.mock('../../../frontend/workshop/src/components/Panel', () => ({ Panel: ({ children }: { children: React.ReactNode }) => <section>{children}</section> }))
import { HandoverPanel } from '../../../frontend/workshop/src/components/HandoverPanel'

it('uses API kit statuses instead of local preview records', () => {
  const equipment = [{ status: 'NOT_ISSUED' }, { status: 'ISSUED' }, { status: 'PARTIALLY_RETURNED' }, { status: 'FULLY_RETURNED' }] as any
  render(<HandoverPanel equipment={equipment} />)
  expect(screen.getByText('3')).toBeTruthy()
  expect(screen.getByText('1')).toBeTruthy()
  expect(screen.getByText('2')).toBeTruthy()
  expect(screen.queryByText('25')).toBeNull()
})
