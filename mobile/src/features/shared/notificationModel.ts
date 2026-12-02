export type InboxNotification = { id: string; kind: string; body: string | null; category: string | null; createdAt: string; readAt: string | null };

export function groupNotifications(rows: InboxNotification[], filter: "all" | "unread") {
  const sorted = [...rows].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return {
    unread: sorted.filter(row => !row.readAt),
    earlier: filter === "all" ? sorted.filter(row => !!row.readAt) : [],
  };
}
