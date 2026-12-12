import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { apiMode, webClient } from "../../../../shared/auth/web-session";
import type { AttendanceNotice } from "../../../../shared/contracts/workshop-attendance";
import {
  isMeetingNotification,
  meetingNotificationTitle,
} from "../../../../shared/meetings/notifications";
import { useMessages } from "@/lib/messages";
import { thisWeek, useReports } from "@/lib/reports";
import { usePartRequests } from "@/lib/partRequests";
import { useStudentSettings } from "@/lib/studentSettings";
import { workshopStock } from "@/lib/workshopInventory";
export type WorkspaceNotification = {
  id: string;
  category: "Messages" | "Reports" | "Meetings" | "Workshop" | "Learning Hub";
  title: string;
  description: string;
  caption: string;
  target:
    | "messages"
    | "reports"
    | "meetings"
    | "requests"
    | "attendance"
    | "workshopMap"
    | "announcement"
    | "learningHub";
  workspaceId?: string;
  chat?: string;
  sample?: boolean;
  priority?: boolean;
  announcementPriority?: "URGENT" | "IMPORTANT" | "NORMAL";
  createdAt?: string;
};
type NotificationState = {
  items: WorkspaceNotification[];
  read: string[];
  dismissed: string[];
  markRead: (id: string) => void;
  markAll: () => void;
  dismiss: (id: string) => void;
  open: boolean;
  setOpen: (value: boolean) => void;
};
const Context = createContext<NotificationState | null>(null);
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { chats, meetings } = useMessages(),
    { weekly } = useReports(),
    { requests } = usePartRequests(),
    { settings } = useStudentSettings();
  const [read, setRead] = useState<string[]>([]),
    [dismissed, setDismissed] = useState<string[]>([]),
    [open, setOpen] = useState(false);
  const [messageThreads, setMessageThreads] = useState<
    { id: string; peerName: string; unread: number; lastMessage: string | null }[]
  >([]);
  const [messageRevision, setMessageRevision] = useState(0);
  useEffect(() => {
    const update = () => setMessageRevision((value) => value + 1);
    window.addEventListener("labassist:messages-read", update);
    return () => window.removeEventListener("labassist:messages-read", update);
  }, []);
  const [attendanceNotices, setAttendanceNotices] = useState<AttendanceNotice[]>([]);
  const [tableNotices, setTableNotices] = useState<
    {
      id: string;
      kind?: string;
      body: string | null;
      category: string | null;
      data?: Record<string, unknown>;
      title?: string | null;
      priority?: "URGENT" | "IMPORTANT" | "NORMAL" | null;
      createdAt: string;
      readAt: string | null;
    }[]
  >([]);
  useEffect(() => {
    if (!apiMode(import.meta.env)) return;
    const timer = window.setInterval(() => setMessageRevision((value) => value + 1), 15000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!apiMode(import.meta.env)) return;
    let active = true;
    webClient(import.meta.env)
      .authorizedRequest<AttendanceNotice[]>("/workshop-attendance/notifications")
      .then((items) => {
        if (active) setAttendanceNotices(items);
      })
      .catch(() => {
        /* Attendance panel provides retry and error feedback. */
      });
    webClient(import.meta.env)
      .authorizedRequest<typeof messageThreads>("/messages")
      .then((rows) => {
        if (active) {
          setMessageThreads(rows);
          const unread = new Set(
            rows.filter((row) => row.unread > 0).map((row) => `live-message-${row.id}`),
          );
          setRead((previous) => previous.filter((id) => !unread.has(id)));
        }
      })
      .catch(() => {});
    webClient(import.meta.env)
      .authorizedRequest<typeof tableNotices>("/notifications")
      .then((items) => {
        if (active) {
          const notices = items.filter(
            (item) =>
              item.category === "table" ||
              item.category === "announcement" ||
              item.category === "equipment" ||
              item.kind === "LEARNING_HUB" ||
              isMeetingNotification(item.kind),
          );
          setTableNotices(notices);
          setRead((previous) => [
            ...new Set([
              ...previous.filter(
                (id) =>
                  !id.startsWith("table-") &&
                  !id.startsWith("announcement-") &&
                  !id.startsWith("equipment-") &&
                  !id.startsWith("meetingevent-") &&
                  !id.startsWith("learning-"),
              ),
              ...notices
                .filter((item) => item.readAt)
                .map(
                  (item) =>
                    `${isMeetingNotification(item.kind) ? "meetingevent" : item.kind === "LEARNING_HUB" ? "learning" : item.category}-${item.id}`,
                ),
            ]),
          ]);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open, messageRevision]);
  const items: WorkspaceNotification[] = [];
  for (const notice of tableNotices.filter((item) => isMeetingNotification(item.kind)))
    items.push({
      id: `meetingevent-${notice.id}`,
      category: "Meetings",
      title: isMeetingNotification(notice.kind)
        ? meetingNotificationTitle(notice.kind, "both", notice.data)
        : "Meeting",
      description: notice.body || "Open Meetings for details.",
      caption: notice.createdAt.slice(0, 10),
      target: "meetings",
      createdAt: notice.createdAt,
    });
  for (const notice of tableNotices.filter((item) => item.kind === "LEARNING_HUB"))
    items.push({
      id: `learning-${notice.id}`,
      category: "Learning Hub",
      title: "Learning Hub · مركز التعلم",
      description: notice.body || "Learning Hub update",
      caption: notice.createdAt.slice(0, 10),
      target: "learningHub",
      ...(typeof notice.data?.["workspaceId"] === "string"
        ? { workspaceId: notice.data["workspaceId"] }
        : {}),
      createdAt: notice.createdAt,
    });
  for (const notice of tableNotices.filter(
    (item) => !isMeetingNotification(item.kind) && item.kind !== "LEARNING_HUB",
  ))
    items.push({
      id: `${notice.category}-${notice.id}`,
      category: "Workshop",
      title:
        notice.category === "announcement"
          ? notice.title || "Workshop announcement"
          : notice.category === "equipment"
            ? "Equipment update \u00b7 \u062a\u062d\u062f\u064a\u062b \u0627\u0644\u0645\u0639\u062f\u0627\u062a"
            : "Workshop table · طاولة الورشة",
      description: notice.body || "Workshop table updated",
      caption: notice.createdAt.slice(0, 10),
      target: notice.category === "table" ? "workshopMap" : "announcement",
      ...(notice.priority ? { announcementPriority: notice.priority } : {}),
      createdAt: notice.createdAt,
    });
  for (const notice of attendanceNotices)
    items.push({
      id: `attendance-${notice.id}`,
      category: "Workshop",
      title: notice.body.startsWith("Attendance corrected to present on ")
        ? "Attendance corrected to present · تم تصحيح الحضور إلى حاضر"
        : "Workshop absence · غياب الورشة",
      description: notice.body,
      caption: notice.createdAt.slice(0, 10),
      createdAt: notice.createdAt,
      target: "attendance",
    });
  for (const thread of messageThreads.filter((thread) => thread.unread > 0))
    items.push({
      id: `live-message-${thread.id}`,
      category: "Messages",
      title: thread.peerName,
      description: settings.messagePreviews
        ? thread.lastMessage || "New message"
        : "Message preview hidden",
      caption: `${thread.unread} unread`,
      target: "messages",
      chat: thread.id,
    });
  for (const chat of (apiMode(import.meta.env) ? [] : chats).filter(
    (chat) => chat.unread > 0 && !chat.muted && chat.kind !== "saved",
  )) {
    const latest = chat.messages.at(-1);
    items.push({
      id: `message-${chat.id}-${latest?.id || "unread"}`,
      category: "Messages",
      title: chat.name,
      description: settings.messagePreviews
        ? latest?.text || latest?.attachment?.name || "New message"
        : "Message preview hidden",
      caption: `${chat.unread} unread message${chat.unread === 1 ? "" : "s"}`,
      target: "messages",
      chat: chat.id,
      sample: ["t1", "t2", "s1", "w1"].includes(latest?.id || ""),
    });
  }
  if (settings.reportReminders) {
    const report = weekly[thisWeek()];
    items.push({
      id: `weekly-${thisWeek()}-${report?.status || "Draft"}-${report?.submittedAt || report?.savedAt || "new"}`,
      category: "Reports",
      title:
        report?.status === "Submitted"
          ? "Weekly report submitted"
          : report?.status === "Reviewed"
            ? "Your weekly report was reviewed"
            : "Your weekly update",
      description:
        report?.status === "Submitted"
          ? "Your report is recorded in this session. You can edit it until supervisor review."
          : report?.feedback?.text || "Capture this week’s work, blockers and next steps.",
      caption: report?.status || "Not started",
      target: "reports",
      sample: !!report?.sample,
    });
  }
  if (settings.meetingReminders) {
    const upcoming = meetings
      .filter(
        (item) =>
          (item.status || "Scheduled") === "Scheduled" &&
          new Date(item.startsAt).getTime() > Date.now(),
      )
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
      .slice(0, 2);
    for (const meeting of upcoming)
      items.push({
        id: `meeting-${meeting.id}-${meeting.startsAt}`,
        category: "Meetings",
        title: meeting.title,
        description: meeting.location || "Open meeting details to prepare.",
        caption: new Date(meeting.startsAt).toLocaleString("en-US", {
          timeZone: "Asia/Hebron",
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        }),
        target: "meetings",
        sample: !!meeting.sample,
      });
  }
  for (const request of requests
    .filter((item) => !["Draft", "Cancelled", "Completed"].includes(item.status))
    .slice(0, 5)) {
    const part = workshopStock.find((item) => item.id === request.partId);
    items.push({
      id: `request-${request.id}-${request.updatedAt}`,
      category: "Workshop",
      title:
        request.status === "Ready for Pickup"
          ? "Your part is ready for pickup"
          : request.status === "Rejected"
            ? "Update on your part request"
            : request.status === "Approved"
              ? "Part request approved"
              : "Your request is pending",
      description: `${part?.name || "Component"} × ${request.quantity}${request.note ? ` · ${request.note}` : " · Awaiting workshop review in this preview."}`,
      caption: request.status,
      target: "requests",
      sample: !!request.sample,
      priority: request.status === "Ready for Pickup",
    });
  }
  const visible = items
    .filter((item) => !dismissed.includes(item.id))
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
  return (
    <Context.Provider
      value={{
        items: visible,
        read,
        dismissed,
        markRead: (id) => {
          const apply = () => setRead((values) => (values.includes(id) ? values : [...values, id]));
          if (id.startsWith("live-message-") && apiMode(import.meta.env)) {
            void webClient(import.meta.env)
              .authorizedRequest(`/messages/${id.slice("live-message-".length)}`)
              .then(() => {
                apply();
                window.dispatchEvent(new Event("labassist:messages-read"));
              })
              .catch(() => {});
          } else if (
            (id.startsWith("table-") ||
              id.startsWith("announcement-") ||
              id.startsWith("equipment-") ||
              id.startsWith("meetingevent-") ||
              id.startsWith("learning-")) &&
            apiMode(import.meta.env)
          )
            void webClient(import.meta.env)
              .authorizedRequest(`/notifications/${id.slice(id.indexOf("-") + 1)}/read`, "POST")
              .then(apply)
              .catch(() => {});
          else apply();
        },
        markAll: () => {
          const apply = () =>
            setRead((values) => [...new Set([...values, ...visible.map((item) => item.id)])]);
          if (apiMode(import.meta.env))
            void webClient(import.meta.env)
              .authorizedRequest("/notifications/read-all", "POST")
              .then(apply)
              .catch(() => {});
          else apply();
        },
        dismiss: (id) => setDismissed((values) => [...values, id]),
        open,
        setOpen,
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useNotifications() {
  const state = useContext(Context);
  if (!state) throw new Error("NotificationsProvider is required");
  return state;
}
