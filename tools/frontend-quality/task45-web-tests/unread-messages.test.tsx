import React from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
const state = vi.hoisted(() => ({ request: vi.fn() }))
vi.mock('../../../shared/auth/web-session', () => ({ apiMode: () => true, webClient: () => ({ authorizedRequest: state.request }) }))
import { useUnreadMessages } from '../../../shared/auth/useUnreadMessages'
const env = {}
function Badge() { return <span>{useUnreadMessages(env)}</span> }
it('sums unread messages and refreshes after a successful read', async () => {
  state.request.mockResolvedValueOnce([{ unread: 2 }, { unread: 3 }]).mockResolvedValue([{ unread: 0 }, { unread: 3 }])
  render(<Badge />)
  await screen.findByText('5')
  window.dispatchEvent(new Event('labassist:messages-read'))
  await waitFor(() => expect(screen.getByText('3')).toBeTruthy())
})
