import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// Drives the restored Department Head Messages screen against a fake Sprint 5 communication API.
const state = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../../../shared/auth/web-session', () => ({ webClient: () => client }));
vi.mock('../../../shared/messaging/realtime', () => ({ MessagingRealtime: class { start() {} stop() {} subscribe() {} unsubscribe() {} typing() {} } }));
const client = { authorizedRequest: state.request, getAccessToken: async () => 'token', getCurrentAccount: async () => ({ id: 'me' }) };
import { LiveDepartmentMessages } from '../../../frontend/department/src/components/LiveDepartmentMessages';

const msg = (id: string, senderId: string, body: string, extra: Record<string, unknown> = {}) => ({ id, senderId, body, createdAt: '2026-01-01T09:00:00Z', sequence: id.replace(/\D/g, '') || '1', reactions: [], attachments: [], readByAccountIds: [], ...extra });
let threads: Record<string, unknown>[];
let messages: Record<string, unknown[]>;
let pins: Record<string, unknown>[];

beforeEach(() => {
  localStorage.clear();
  threads = [
    { id: 'chat', kind: 'DIRECT', name: '', peerName: 'Noor Saleh', peerRole: 'WORKSHOP_MANAGER', peerId: 'noor', unread: 2, lastMessage: 'Reminder', lastActivity: '2026-01-01T09:00:00Z' },
    { id: 'team', kind: 'GROUP', name: 'Supervisors', peerName: null, unread: 0, lastMessage: '', muted: true },
  ];
  messages = {
    chat: [msg('m1', 'noor', 'Reminder'), msg('m2', 'me', 'On it', { readByAccountIds: ['noor'] })],
    team: [msg('g1', 'sup', 'Group hello')],
  };
  pins = [];
  state.request.mockReset();
  state.request.mockImplementation(async (path: string, method?: string) => {
    if (path === '/communication/conversations') return threads;
    if (path === '/communication/request-id') return { id: 'request' };
    const history = path.match(/^\/communication\/(direct|groups)\/(\w+)\/messages$/);
    if (history && !method) return messages[history[2]] ?? [];
    if (path.endsWith('/files')) return [];
    if (path.endsWith('/pins')) return pins;
    if (path === '/communication/groups/team/members') return [{ id: 'me', fullName: 'Department Head', role: 'DEPARTMENT_HEAD' }, { id: 'sup', fullName: 'Dr. Lina', role: 'SUPERVISOR' }];
    if (path.startsWith('/communication/users')) return [{ id: 'sami', fullName: 'Sami Odeh', role: 'STUDENT', accountNumber: '12217844' }];
    if (path.includes('/search?q=')) return [msg('m1', 'noor', 'Reminder')];
    if (path === '/communication/direct' && method === 'POST') return { id: 'chat' };
    if (path === '/communication/groups' && method === 'POST') return { id: 'team' };
    return {};
  });
});
afterEach(cleanup);

const openChat = async (name: RegExp) => {
  render(<LiveDepartmentMessages />);
  fireEvent.click(await screen.findByRole('button', { name }));
};
const article = (text: string) => screen.getByText(text, { selector: 'p' }).closest('article')!;
const called = (...args: unknown[]) => waitFor(() => expect(state.request).toHaveBeenCalledWith(...args));

it('keeps the original conversation list, filters and seen state', async () => {
  render(<LiveDepartmentMessages />);
  expect(await screen.findByRole('button', { name: /Noor Saleh/ })).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Messages' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /^Groups/ }));
  expect(screen.queryByRole('button', { name: /Noor Saleh/ })).toBeNull();
  expect(screen.getByRole('button', { name: /Supervisors/ })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /^Individual/ }));
  expect(screen.getByRole('button', { name: /Noor Saleh/ })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /^Unread/ }));
  expect(screen.queryByRole('button', { name: /Supervisors/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /^All/ }));
  fireEvent.change(screen.getByLabelText('Search conversations'), { target: { value: 'super' } });
  expect(screen.queryByRole('button', { name: /Noor Saleh/ })).toBeNull();
  fireEvent.change(screen.getByLabelText('Search conversations'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: /Noor Saleh/ }));
  expect(await screen.findByText('On it')).toBeTruthy();
  expect(screen.getByLabelText('Seen by Noor Saleh')).toBeTruthy();
  await called('/communication/conversations/chat/read', 'POST', expect.anything());
  fireEvent.click(screen.getByRole('button', { name: 'Back to conversations' }));
});

it('stars a conversation from the info panel and keeps it in the Starred filter', async () => {
  await openChat(/Noor Saleh/);
  await screen.findByText('On it');
  fireEvent.click(screen.getByRole('button', { name: 'Conversation info' }));
  fireEvent.click(screen.getByRole('button', { name: 'Star conversation' }));
  expect(JSON.parse(localStorage.getItem('labassist.department.starredConversations') ?? '[]')).toEqual(['chat']);
  fireEvent.click(screen.getByRole('button', { name: /^Starred/ }));
  expect(screen.getAllByText('Noor Saleh').length).toBeGreaterThan(0);
  expect(screen.queryByRole('button', { name: /Supervisors/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Unstar conversation' }));
  fireEvent.click(screen.getByRole('button', { name: 'Close conversation info' }));
});

it('sends, replies to and searches messages through the real hook', async () => {
  await openChat(/Noor Saleh/);
  await screen.findByText('On it');
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Thank you' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
  await called('/communication/direct/chat/messages', 'POST', { requestId: 'request', body: 'Thank you' });
  fireEvent.click(within(article('Reminder')).getByRole('button', { name: 'Reply' }));
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Replying' } });
  fireEvent.keyDown(screen.getByLabelText('Message'), { key: 'Enter' });
  await called('/communication/conversations/chat/replies', 'POST', { requestId: 'request', body: 'Replying', replyToId: 'm1' });
  fireEvent.click(screen.getByRole('button', { name: 'Search messages' }));
  fireEvent.change(screen.getByLabelText('Search message text'), { target: { value: 'Remind' } });
  fireEvent.submit(screen.getByLabelText('Search message text').closest('form')!);
  await called('/communication/conversations/chat/search?q=Remind');
  expect(await screen.findByText(/1 results/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Close message search' }));
  expect(screen.queryByLabelText('Search message text')).toBeNull();
});

it('uses the themed action menu for edit, pin, reactions and deletion', async () => {
  await openChat(/Noor Saleh/);
  const mine = (await screen.findByText('On it')).closest('article')!;
  fireEvent.click(within(mine).getByRole('button', { name: 'Message actions' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'On it now' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
  await called('/communication/conversations/chat/messages/m2', 'PATCH', { body: 'On it now' });
  fireEvent.click(within(mine).getByRole('button', { name: 'Message actions' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: /^Pin/ }));
  await called('/communication/conversations/chat/messages/m2/pin', 'PUT');
  fireEvent.click(within(mine).getByRole('button', { name: 'Message actions' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete for everyone' }));
  await called('/communication/conversations/chat/messages/m2/everyone', 'DELETE');
  const theirs = screen.getByText('Reminder', { selector: 'p' }).closest('article')!;
  fireEvent.click(within(theirs).getByRole('button', { name: 'Message actions' }));
  fireEvent.click((await screen.findAllByRole('button', { name: /^React / }))[0]);
  await called('/communication/conversations/chat/messages/m1/reaction', 'PUT', expect.anything());
});

it('forwards a message and shows pinned messages', async () => {
  pins = [{ messageId: 'm1' }];
  await openChat(/Noor Saleh/);
  await screen.findByText('On it');
  fireEvent.click(within(article('Reminder')).getByRole('button', { name: 'Forward' }));
  const dialog = await screen.findByRole('dialog', { name: 'Forward message' });
  fireEvent.click(within(dialog).getByRole('button', { name: /Supervisors/ }));
  await called('/communication/conversations/team/forwards', 'POST', expect.objectContaining({ sourceMessageId: 'm1' }));
  fireEvent.click(screen.getByRole('button', { name: 'More options' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Pinned messages' }));
  const pinned = await screen.findByRole('dialog', { name: 'Pinned messages' });
  expect(within(pinned).getByText('Reminder')).toBeTruthy();
  fireEvent.click(within(pinned).getByRole('button', { name: 'Close' }));
  fireEvent.click(screen.getByRole('button', { name: 'More options' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Mute for 1 week' }));
  await called('/communication/conversations/chat/mute', 'PUT', { duration: '1w' });
});

it('starts direct and group conversations from the people search dialog', async () => {
  render(<LiveDepartmentMessages />);
  fireEvent.click(await screen.findByRole('button', { name: 'New message' }));
  fireEvent.change(screen.getByLabelText('Find people'), { target: { value: 'Sami' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Message Sami Odeh' }));
  await called('/communication/direct', 'POST', { peerId: 'sami' });
  fireEvent.click(screen.getByRole('button', { name: 'New message' }));
  fireEvent.change(screen.getByLabelText('Find people'), { target: { value: 'Sami' } });
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Add Sami Odeh to a new group' }));
  fireEvent.change(screen.getByLabelText('Group name'), { target: { value: 'Lab team' } });
  fireEvent.click(screen.getByRole('button', { name: /Create group/ }));
  await called('/communication/groups', 'POST', { name: 'Lab team', members: ['sami'] });
});

it('manages group members, renames and leaves a group', async () => {
  await openChat(/Supervisors/);
  expect(await screen.findByText('Group hello')).toBeTruthy();
  expect(screen.getAllByText('Dr. Lina').length).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole('button', { name: 'Conversation info' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Remove Dr. Lina' }));
  await called('/communication/groups/team/members/sup', 'DELETE');
  fireEvent.click(screen.getByRole('button', { name: /Add people|Add member/ }));
  fireEvent.change(screen.getByLabelText('Find people'), { target: { value: 'Sami' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Add Sami Odeh' }));
  await called('/communication/groups/team/members', 'POST', { accountId: 'sami' });
  fireEvent.click(screen.getByRole('button', { name: 'Unmute conversation' }));
  await called('/communication/conversations/team/mute', 'PUT', { duration: 'off' });
  fireEvent.click(screen.getByRole('button', { name: 'More options' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Rename group' }));
  const rename = await screen.findByRole('dialog', { name: 'Rename group' });
  fireEvent.change(within(rename).getByLabelText('Group name'), { target: { value: 'Supervisors 2026' } });
  fireEvent.submit(within(rename).getByLabelText('Group name').closest('form')!);
  await called('/communication/groups/team', 'PATCH', { name: 'Supervisors 2026' });
  fireEvent.click(screen.getByRole('button', { name: 'More options' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Leave group' }));
  await called('/communication/groups/team/leave', 'POST');
});

it('attaches files and reports API failures without crashing', async () => {
  await openChat(/Noor Saleh/);
  await screen.findByText('On it');
  const input = document.querySelector('input[type=file]') as HTMLInputElement;
  const file = new File(['abc'], 'report.pdf', { type: 'application/pdf' });
  await act(async () => { fireEvent.change(input, { target: { files: [file] } }); });
  expect(screen.getByText('report.pdf')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Remove report.pdf' }));
  expect(screen.queryByText('report.pdf')).toBeNull();
  state.request.mockImplementation(async () => { throw new Error('Network down'); });
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Will fail' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
  await waitFor(() => expect(document.body.textContent).toMatch(/Unable to send\. Your message is preserved/));
});
