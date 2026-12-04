import type { MeetingAttentionNotification } from './attention';

export type MeetingNotificationClient = { authorizedRequest<T = unknown>(path: string, method?: string, body?: unknown): Promise<T> };

/** Read only the notification snapshot belonging to items that have actually been rendered. */
export async function markVisibleMeetingUpdates(client: MeetingNotificationClient, meetingIds: readonly string[], requestIds: readonly string[], active: () => boolean = () => true) {
  if (!meetingIds.length && !requestIds.length) return false;
  const meetings = new Set(meetingIds), requests = new Set(requestIds);
  const notifications = await client.authorizedRequest<MeetingAttentionNotification[]>('/notifications');
  if (!active()) return false;
  const ids = notifications.filter(n => !n.readAt && n.id && n.kind.startsWith('MEETING_') &&
    ((n.meetingId && meetings.has(n.meetingId)) || (n.meetingRequestId && requests.has(n.meetingRequestId)))).map(n => n.id!);
  if (!ids.length) return false;
  const results = await Promise.allSettled(ids.map(id => active() ? client.authorizedRequest(`/notifications/${encodeURIComponent(id)}/read`, 'POST') : Promise.reject()));
  return results.some(result => result.status === 'fulfilled');
}
