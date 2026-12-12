export type InboxNotification = { id: string; kind: string; body: string | null; category: string | null; data?: Record<string, unknown>; title?: string | null; priority?: "URGENT" | "IMPORTANT" | "NORMAL" | null; createdAt: string; readAt: string | null };

export function notificationMapTarget(category: string | null, role: string | undefined) {
  return category === "table" && role === "STUDENT" ? "/native/student/map" : null;
}

/** Destination for a tapped notification: the workshop map for table updates, Meetings for meeting events. */
export function notificationTarget(row: Pick<InboxNotification, "kind" | "category">, role: string | undefined) {
  if (row.kind.startsWith("MEETING") && (role === "STUDENT" || role === "SUPERVISOR")) return `/native/${role.toLowerCase()}/meetings`;
  if (row.kind === "LEARNING_HUB" && role === "STUDENT") return "/native/student/learning";
  return notificationMapTarget(row.category, role);
}

export function groupNotifications(rows: InboxNotification[], filter: "all" | "unread") {
  const sorted = [...rows].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return {
    unread: sorted.filter(row => !row.readAt),
    earlier: filter === "all" ? sorted.filter(row => !!row.readAt) : [],
  };
}
