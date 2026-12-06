import React, { useEffect } from 'react'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
const state = vi.hoisted(() => ({ request: vi.fn(), receive: null as null | ((event:any)=>void) }))
vi.mock('@/features/auth/client', () => ({ apiUrl: 'http://localhost:3100/v1', authClient: { authorizedRequest: state.request } }))
vi.mock('../../../shared/messaging/realtime', () => ({ MessagingRealtime: class { constructor(_base:unknown,_client:unknown,receive:(event:any)=>void) { state.receive=receive } start() {} stop() {} } }))
vi.mock('expo-router', () => ({ useFocusEffect: (fn: () => void) => useEffect(fn, [fn]) }))
import { notificationsChanged, useUnreadMessages } from '../../../mobile/src/features/shared/notificationInbox'
afterEach(cleanup)
function Badge() { return <span>{useUnreadMessages()}</span> }
it('sums unread messages and refreshes when a conversation is read', async () => {
  state.request.mockResolvedValueOnce([{kind:'DIRECT',unread:1},{kind:'GROUP',unread:2},{kind:'PROJECT',unread:4}]).mockResolvedValue([{kind:'GROUP',unread:1}])
  render(<Badge />)
  await screen.findByText('3')
  notificationsChanged()
  await waitFor(() => expect(screen.getByText('1')).toBeTruthy())
  expect(state.request).toHaveBeenCalledWith('/communication/conversations')
})

it('updates from a realtime group event while excluding legacy project updates', async () => {
  state.request.mockReset();
  state.request.mockResolvedValueOnce([{kind:'GROUP',unread:2},{kind:'PROJECT',unread:8}]).mockResolvedValue([{kind:'GROUP',unread:4},{kind:'PROJECT',unread:8}]);
  const view=render(<Badge />);
  await screen.findByText('2');
  state.receive?.({type:'change',id:'1',conversationId:'group',kind:'message'});
  await waitFor(() => expect(screen.getByText('4')).toBeTruthy());
  view.unmount();
});
