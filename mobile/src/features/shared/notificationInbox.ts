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
