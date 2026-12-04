import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const data = vi.hoisted(() => ({ withdraw: vi.fn(), decline: vi.fn(), request: vi.fn(async () => []), visible: vi.fn() }));
vi.mock('@/features/shared/notificationInbox', () => ({ useMeetingUnread: () => ({ all: 0, requests: 0 }), notificationsChanged: () => {} }));
vi.mock('@/features/auth/client', () => ({ authClient: { getCurrentAccount: async () => ({ id:'self', fullName:'Real User' }), authorizedRequest:data.request } }));
vi.mock('@/components', () => ({ AppText: ({ children }: any) => <span>{children}</span>, Button: ({ title, onPress }: any) => <button onClick={onPress}>{title}</button> }));
vi.mock('@/components/MobileKit', () => ({ Panel: ({ children, title }: any) => <section aria-label={title}>{children}</section>, useCopy: () => (en:string) => en }));
vi.mock('@/components/MobileInput', () => ({ MobileInput: () => <input /> }));
vi.mock('@/features/student/StudentMeetingsPanel', () => ({ StudentMeetingsPanel: () => <div>Original meeting list</div> }));
vi.mock('@/state/WorkspaceProvider', () => ({ WorkspaceOverride: ({ children }: any) => <>{children}</> }));
vi.mock('@/native/router', () => ({ router: { push: vi.fn() } }));
vi.mock('../../../shared/meetings/visible-updates', () => ({ useVisibleMeetingUpdates: (...args:unknown[]) => data.visible(...args) }));
vi.mock('../../../shared/meetings/useMeetings', () => ({
  meetingErrorText: () => 'error', toWindow: () => ({}),
  useMeetings: () => ({ meetings:[], options:[], now:Date.now(), loading:false, error:'', form:null,
    requests:[
      {id:'open', title:'Open request', status:'PENDING', projectName:'Project', requestedBy:{fullName:'Student'}, supervisor:{fullName:'Supervisor'}, startsAt:'2099-01-01T10:00:00Z', endsAt:'2099-01-01T11:00:00Z'},
      {id:'closed', title:'Accepted request', status:'ACCEPTED', projectName:'Project', requestedBy:{fullName:'Student'}, supervisor:{fullName:'Supervisor'}, startsAt:'2099-01-02T10:00:00Z', endsAt:'2099-01-02T11:00:00Z'}
    ], withdrawRequest:data.withdraw, declineRequest:data.decline })
}));
import { LiveMeetingsPanel } from '../../../mobile/src/native/LiveMeetingsPanel';
afterEach(() => { cleanup(); vi.clearAllMocks(); });
it.each(['student','supervisor'] as const)('shows closed requests for %s and scopes read tracking to displayed requests', async role => {
  render(<LiveMeetingsPanel role={role} />);
  await screen.findByText('Accepted request');
  expect(screen.getByText('Original meeting list')).toBeTruthy();
  expect(screen.getAllByRole('button', {name:role === 'student' ? 'Withdraw' : 'Decline'})).toHaveLength(1);
  expect(data.visible.mock.calls.some((args:any[]) => Array.isArray(args[4]) && args[4].includes('open') && args[4].includes('closed'))).toBe(true);
  if (role === 'student') { fireEvent.click(screen.getByRole('button', {name:'Withdraw'})); expect(data.withdraw).toHaveBeenCalledOnce(); }
});
