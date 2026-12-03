export type InboxNotification = { id: string; kind: string; body: string | null; category: string | null; title?: string | null; priority?: "URGENT" | "IMPORTANT" | "NORMAL" | null; createdAt: string; readAt: string | null };

export function notificationMapTarget(category: string | null, role: string | undefined) {
  return category === "table" && role === "STUDENT" ? "/native/student/map" : null;
}

export function groupNotifications(rows: InboxNotification[], filter: "all" | "unread") {
  const sorted = [...rows].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return {
    unread: sorted.filter(row => !row.readAt),
    earlier: filter === "all" ? sorted.filter(row => !!row.readAt) : [],
  };
}
