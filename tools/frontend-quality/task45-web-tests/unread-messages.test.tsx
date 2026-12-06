import React from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
const state = vi.hoisted(() => ({ request: vi.fn(), receive: null as null | ((event: any) => void) }))
vi.mock('../../../shared/messaging/realtime', () => ({ MessagingRealtime: class { constructor(_base:unknown,_client:unknown,receive:(event:any)=>void) { state.receive=receive } start() {} stop() {} } }))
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

it('refreshes group counts after a realtime change and excludes legacy project threads', async () => {
  state.request.mockResolvedValueOnce([{kind:'GROUP',unread:2},{kind:'PROJECT',unread:8}]).mockResolvedValue([{kind:'GROUP',unread:3},{kind:'PROJECT',unread:8}]);
  const {unmount} = render(<Badge />);
  await screen.findByText('2');
  state.receive?.({type:'change',id:'1',conversationId:'group',kind:'message'});
  await waitFor(() => expect(screen.getByText('3')).toBeTruthy());
  unmount();
});
