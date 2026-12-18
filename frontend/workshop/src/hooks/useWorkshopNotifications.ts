import { useCallback, useEffect, useState } from "react";
import { apiMode, webClient } from "../../../../shared/auth/web-session";
export type WorkshopNotice = {
  id: string;
  kind: string;
  title: string | null;
  body: string | null;
  category: string | null;
  createdAt: string;
  readAt: string | null;
};
export function useWorkshopNotifications() {
  const [rows, setRows] = useState<WorkshopNotice[]>([]),
    [error, setError] = useState(false);
  const reload = useCallback(async () => {
    try {
      setRows(
        await webClient(import.meta.env).authorizedRequest<WorkshopNotice[]>("/notifications"),
      );
      setError(false);
    } catch {
      setError(true);
    }
  }, []);
  useEffect(() => {
    if (!apiMode(import.meta.env)) return;
    void reload();
    window.addEventListener("focus", reload);
    window.addEventListener("workshop-notifications-changed", reload);
    return () => {
      window.removeEventListener("focus", reload);
      window.removeEventListener("workshop-notifications-changed", reload);
    };
  }, [reload]);
  return { rows, error, reload, unread: rows.filter((r) => !r.readAt).length };
}
