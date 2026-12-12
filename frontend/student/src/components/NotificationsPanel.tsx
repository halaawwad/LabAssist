import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowUpRight,
  Bell,
  BookOpen,
  CalendarDays,
  CheckCheck,
  FileText,
  MessageSquare,
  Package,
  Settings,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useNotifications, type WorkspaceNotification } from "@/lib/notifications";
const icons = {
  Messages: MessageSquare,
  Reports: FileText,
  Meetings: CalendarDays,
  Workshop: Package,
  "Learning Hub": BookOpen,
};
export function NotificationBell({ sidebar = false }: { sidebar?: boolean }) {
  const { items, read, setOpen } = useNotifications();
  const count = items.filter((item) => !read.includes(item.id)).length;
  return (
    <button
      aria-label={`Notifications${count ? `, ${count} unread` : ""}`}
      className={sidebar ? "workspace-notification-entry" : "insight-icon-button notification-bell"}
      onClick={() => setOpen(true)}
    >
      <Bell size={sidebar ? 17 : 18} />
      {sidebar && <span>Notifications</span>}
      {count > 0 && <b className="notification-count">{count > 9 ? "9+" : count}</b>}
    </button>
  );
}
export function NotificationsPanel() {
  const state = useNotifications(),
    navigate = useNavigate();
  const [filter, setFilter] = useState("All"),
    [category, setCategory] = useState("All updates");
  const unread = state.items.filter((item) => !state.read.includes(item.id)).length;
  const visible = state.items.filter(
    (item) =>
      (filter !== "Unread" || !state.read.includes(item.id)) &&
      (category === "All updates" || item.category === category),
  );
  const openItem = (item: WorkspaceNotification) => {
    state.markRead(item.id);
    state.setOpen(false);
    if (item.target === "workshopMap") window.dispatchEvent(new Event("labassist:workshop-map"));
    else if (item.target === "announcement") return;
    else if (item.target === "messages")
      navigate({ to: "/messages", search: item.chat ? { chat: item.chat } : {} });
    else if (item.target === "reports") navigate({ to: "/reports", search: { type: "weekly" } });
    else if (item.target === "meetings") navigate({ to: "/meetings" });
    else if (item.target === "attendance") navigate({ to: "/" });
    else if (item.target === "learningHub")
      navigate({
        to: "/learning-hub",
        search: item.workspaceId ? { workspace: item.workspaceId } : {},
      });
    else navigate({ to: "/inventory", search: { tab: "requests" } });
  };
  return (
    <Dialog open={state.open} onOpenChange={state.setOpen}>
      <DialogContent className="notifications-panel">
        <DialogHeader>
          <div className="notifications-heading">
            <span>
              <Bell size={22} />
              <i />
            </span>
            <div>
              <DialogTitle>Notifications</DialogTitle>
              <DialogDescription>
                {unread ? `${unread} updates you haven’t read yet.` : "You’re all caught up."}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <div className="notifications-top-actions">
          <div>
            {["All", "Unread"].map((value) => (
              <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>
                {value}
                {value === "Unread" && <b>{unread}</b>}
              </button>
            ))}
          </div>
          <button disabled={!unread} onClick={state.markAll}>
            <CheckCheck size={14} />
            Mark all read
          </button>
        </div>
        <div className="notifications-category-bar">
          {["All updates", "Messages", "Reports", "Meetings", "Workshop"].map((value) => (
            <button
              key={value}
              aria-pressed={category === value}
              onClick={() => setCategory(value)}
            >
              {value}
            </button>
          ))}
        </div>
        <div className="notifications-feed">
          {visible.map((item) => {
            const Icon = icons[item.category],
              isUnread = !state.read.includes(item.id);
            return (
              <article
                className={`notification-item notification-${item.category.toLowerCase()} ${isUnread ? "notification-unread" : ""}`}
                key={item.id}
              >
                <button className="notification-open" onClick={() => openItem(item)}>
                  <span className="notification-item-icon">
                    <Icon size={19} />
                  </span>
                  <span className="notification-item-copy">
                    <span className="notification-item-tags">
                      <small>{item.category}</small>
                      {item.sample && <em>Example</em>}
                      {item.priority && <em>Ready to collect</em>}
                      {item.announcementPriority && (
                        <em
                          style={{
                            color:
                              item.announcementPriority === "URGENT"
                                ? "#b42318"
                                : item.announcementPriority === "IMPORTANT"
                                  ? "#b54708"
                                  : "#386640",
                          }}
                        >
                          {item.announcementPriority}
                        </em>
                      )}
                    </span>
                    <strong>{item.title}</strong>
                    <span className="notification-item-description">{item.description}</span>
                    <span className="notification-item-caption">
                      {item.caption}
                      <ArrowUpRight size={11} />
                    </span>
                  </span>
                  {isUnread && <i className="notification-unread-dot" />}
                </button>
                <div className="notification-item-actions">
                  {isUnread && (
                    <button
                      aria-label={`Mark ${item.title} as read`}
                      title="Mark as read"
                      onClick={() => state.markRead(item.id)}
                    >
                      <CheckCheck size={13} />
                    </button>
                  )}
                  {item.target !== "announcement" && (
                    <button
                      aria-label={`Dismiss ${item.title}`}
                      title="Dismiss"
                      onClick={() => state.dismiss(item.id)}
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
          {!visible.length && (
            <div className="notifications-empty">
              <span>
                <CheckCheck size={32} />
              </span>
              <h3>{filter === "Unread" ? "A clear little inbox." : "Nothing here right now."}</h3>
              <p>New updates will appear as your project moves forward.</p>
              <button
                onClick={() => {
                  setFilter("All");
                  setCategory("All updates");
                }}
              >
                Show all updates
              </button>
            </div>
          )}
        </div>
        <footer className="notifications-footer">
          <span>Project updates · Examples are labeled</span>
          <button
            onClick={() => {
              state.setOpen(false);
              navigate({ to: "/settings" });
            }}
          >
            <Settings size={13} />
            Preferences
          </button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
