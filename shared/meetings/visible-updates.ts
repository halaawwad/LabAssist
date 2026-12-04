import { useEffect } from 'react';
import { markVisibleMeetingUpdates, type MeetingNotificationClient } from './visible-read';
export { markVisibleMeetingUpdates } from './visible-read';

/** Runs when the visible item set or selected view changes, not on incoming notifications. */
export function useVisibleMeetingUpdates(client: MeetingNotificationClient, enabled: boolean, view: string, meetingIds: readonly string[], requestIds: readonly string[], changed: () => void) {
  const meetingsKey = JSON.stringify([...meetingIds].sort()), requestsKey = JSON.stringify([...requestIds].sort());
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void markVisibleMeetingUpdates(client, JSON.parse(meetingsKey), JSON.parse(requestsKey), () => active)
      .then(didChange => { if (didChange) changed(); }).catch(() => undefined);
    return () => { active = false; };
  }, [client, enabled, view, meetingsKey, requestsKey, changed]);
}
