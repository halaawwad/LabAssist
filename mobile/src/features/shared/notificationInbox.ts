import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import { apiUrl, authClient } from "@/features/auth/client";
import { MessagingRealtime } from "../../../../shared/messaging/realtime";

import { emptyMeetingUnread, meetingUnreadCounts, type MeetingAttentionNotification } from "../../../../shared/meetings/attention";
import type { MeetingSummary } from "../../../../shared/contracts/meetings";
import type { InboxNotification } from "./notificationModel";
const listeners = new Set<() => void>();
export function notificationsChanged() { listeners.forEach(listener => listener()); }

export function useUnreadNotifications(enabled = true) {
  const [count, setCount] = useState<number | null>(null);
  useFocusEffect(useCallback(() => {
    let active = true;
    const load = () => {
      if (!enabled) { setCount(null); return; }
      authClient.authorizedRequest<InboxNotification[]>("/notifications")
        .then(rows => { if (active) setCount(rows.filter(row => !row.readAt).length); })
        .catch(() => { if (active) setCount(null); });
    };
    load(); listeners.add(load);
    return () => { active = false; listeners.delete(load); };
  }, [enabled]));
  return count;
}

export function useUnreadMessages(enabled = true) {
  const [count, setCount] = useState(0);
  useFocusEffect(useCallback(() => {
    let active = true, revision = 0;
    if (!enabled) { setCount(0); return () => { active = false; }; }
    const load = () => {
      const request = ++revision;
      authClient.authorizedRequest<{kind:string; unread:number}[]>("/communication/conversations")
        .then(rows => { if (active && request === revision) setCount(rows.filter(row => row.kind !== "PROJECT").reduce((total, row) => total + row.unread, 0)); })
        .catch(() => undefined);
    };
    const connection = new MessagingRealtime(apiUrl, authClient, event => { if (event.type === "change" || (event.type === "state" && event.connected)) load(); });
    load(); listeners.add(load); connection.start();
    const timer = setInterval(load, 10000);
    return () => { active = false; connection.stop(); clearInterval(timer); listeners.delete(load); };
  }, [enabled]));
  return count;
}

export function useMeetingUnread(role: "student" | "supervisor" | null) {
  const [counts, setCounts] = useState(emptyMeetingUnread);
  useFocusEffect(useCallback(() => {
    let active = true, revision = 0;
    if (!role) { setCounts(emptyMeetingUnread()); return () => { active = false; }; }
    const load = () => {
      const request = ++revision;
      void Promise.all([authClient.authorizedRequest<MeetingSummary[]>("/meetings"), authClient.authorizedRequest<MeetingAttentionNotification[]>("/notifications")]).then(([meetings,notifications]) => {
        if (active && request === revision) setCounts(meetingUnreadCounts(role, meetings, notifications));
      }).catch(() => undefined);
    };
    const connection = new MessagingRealtime(apiUrl, authClient, event => { if (event.type === "notifications" || (event.type === "state" && event.connected)) load(); });
    load(); listeners.add(load); connection.start(); const timer = setInterval(load, 30000);
    return () => { active = false; connection.stop(); listeners.delete(load); clearInterval(timer); };
  }, [role]));
  return counts;
}
export function useMeetingAttention(role: "student" | "supervisor" | null) { return useMeetingUnread(role).all; }
