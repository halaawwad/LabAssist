import React from 'react';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { useVisibleMeetingUpdates } from '../../../shared/meetings/visible-updates';

afterEach(cleanup);
it('reads visible items after loading and leaves later updates unread until the view is reopened', async () => {
  const notifications = [{ id: 'a', kind: 'MEETING_INVITE', readAt: null, meetingId: 'm' }];
  const calls: string[] = [];
  const client = { authorizedRequest: async <T,>(path: string): Promise<T> => { calls.push(path); return (path === '/notifications' ? notifications : {}) as T; } };
  const changed = () => {};
  function View({ loaded, view }: { loaded: boolean; view: string }) {
    useVisibleMeetingUpdates(client, loaded, view, ['m'], [], changed);
    return null;
  }
  const screen = render(<View loaded={false} view="upcoming" />);
  expect(calls).toEqual([]);
  screen.rerender(<View loaded view="upcoming" />);
  await waitFor(() => expect(calls).toContain('/notifications/a/read'));
  notifications.push({ id: 'b', kind: 'MEETING_UPDATED', readAt: null, meetingId: 'm' });
  screen.rerender(<View loaded view="upcoming" />);
  expect(calls).not.toContain('/notifications/b/read');
  screen.rerender(<View loaded view="all" />);
  await waitFor(() => expect(calls).toContain('/notifications/b/read'));
});
