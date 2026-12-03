import React, { useEffect } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
const state = vi.hoisted(() => ({ request: vi.fn() }))
vi.mock('@/features/auth/client', () => ({ authClient: { authorizedRequest: state.request } }))
vi.mock('expo-router', () => ({ useFocusEffect: (fn: () => void) => useEffect(fn, [fn]) }))
import { notificationsChanged, useUnreadMessages } from '../../../mobile/src/features/shared/notificationInbox'
function Badge() { return <span>{useUnreadMessages()}</span> }
it('sums unread messages and refreshes when a conversation is read', async () => {
  state.request.mockResolvedValueOnce([{ unread: 2 }, { unread: 1 }]).mockResolvedValue([{ unread: 0 }, { unread: 1 }])
  render(<Badge />)
  await screen.findByText('3')
  notificationsChanged()
  await waitFor(() => expect(screen.getByText('1')).toBeTruthy())
})
