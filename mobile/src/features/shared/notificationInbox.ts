import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import { authClient } from "@/features/auth/client";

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
    let active = true;
    const load = () => {
      if (!enabled) { setCount(0); return; }
      authClient.authorizedRequest<{ unread: number }[]>("/messages")
        .then(rows => { if (active) setCount(rows.reduce((sum, row) => sum + row.unread, 0)); })
        .catch(() => { if (active) setCount(0); });
    };
    load(); listeners.add(load);
    const timer = setInterval(load, 10000);
    return () => { active = false; clearInterval(timer); listeners.delete(load); };
  }, [enabled]));
  return count;
}
