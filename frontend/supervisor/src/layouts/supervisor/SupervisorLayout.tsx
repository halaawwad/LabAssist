import { useMeetingAttention } from "../../../../../shared/auth/useMeetingAttention";
import { useUnreadMessages } from "../../../../../shared/auth/useUnreadMessages";
import { LocalStorageNotice } from "../../../../../shared/web/LocalStorageNotice";
import { apiMode, webClient } from "../../../../../shared/auth/web-session";
import { useEffect, useState, type ReactNode } from "react";
import { LabAssistBrand } from "../../../../../shared/web/LabAssistBrand";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { LogoutDialog } from "../../components/supervisor/account/LogoutDialog";
import { sidebarItems, type SidebarItem } from "../../data/supervisor/supervisorMockData";
import { useI18n } from "../../i18n/i18nContext";
import { useNotifications } from "../../state/supervisor/notificationsContext";

type SupervisorLayoutProps = {
  children?: ReactNode;
};

const primaryItems = sidebarItems.filter((item) => !item.footer);
const footerItems = sidebarItems.filter((item) => item.footer);

/** How long a section reached from a notification stays highlighted. */
const targetHighlightMs = 1800;

export function SupervisorLayout({ children }: SupervisorLayoutProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const termKey =
    "labassist.supervisor.selectedTerm." + (webClient(import.meta.env).account?.id || "demo");
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const term = params.get("term");
    if (term) sessionStorage.setItem(termKey, term);
    else {
      params.set("term", sessionStorage.getItem(termKey) || "current");
      navigate(
        { pathname: location.pathname, search: params.toString(), hash: location.hash },
        { replace: true },
      );
    }
  }, [location.pathname, location.search, location.hash, navigate, termKey]);
  const { t, tp } = useI18n();
  const { unreadCount: demoUnreadCount } = useNotifications();
  const unreadCount = apiMode(import.meta.env) ? 0 : demoUnreadCount;
  const [confirmLogout, setConfirmLogout] = useState(false);
  const unreadMessages = useUnreadMessages(import.meta.env);
  const meetingAttention = useMeetingAttention(import.meta.env, "supervisor");

  const routeClass =
    {
      "/supervisor/projects": "is-projects-route",
      "/supervisor/students": "is-students-route",
      "/supervisor/progress": "is-progress-route",
      "/supervisor/tasks": "is-tasks-route",
      "/supervisor/issues": "is-issues-route",
      "/supervisor/reports": "is-account-route",
      "/supervisor/meetings": "is-account-route",
      "/supervisor/messages": "is-account-route",
      "/supervisor/final-reports": "is-account-route",
      "/supervisor/notifications": "is-account-route",
      "/supervisor/profile": "is-account-route",
      "/supervisor/settings": "is-account-route",
    }[location.pathname] ?? "";

  // Links such as notifications point at a section (#id): scroll it into view and flash it briefly.
  useEffect(() => {
    if (!location.hash) return;
    const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (!target) return;
    const section = target.closest("section") ?? target;
    section.scrollIntoView({ behavior: "smooth", block: "center" });
    section.classList.add("is-linked-target");
    const timer = window.setTimeout(
      () => section.classList.remove("is-linked-target"),
      targetHighlightMs,
    );
    return () => {
      window.clearTimeout(timer);
      section.classList.remove("is-linked-target");
    };
  }, [location]);

  const renderItem = (item: SidebarItem) => {
    const label = t(`nav.${item.id}`);
    const badgeCount =
      item.id === "messages"
        ? unreadMessages
        : item.id === "meetings"
          ? meetingAttention
          : item.id === "notifications"
            ? unreadCount
            : 0;
    const showBadge = badgeCount > 0;

    const icon = showBadge ? (
      <span className="nav-icon-with-badge">
        <item.icon size={21} />
        <small aria-hidden="true">{badgeCount}</small>
      </span>
    ) : (
      <item.icon size={21} />
    );

    if (item.route) {
      return (
        <NavLink
          className={({ isActive }) => `nav-item ${isActive ? "is-active" : ""}`}
          key={item.id}
          to={`${item.route}?term=${encodeURIComponent(new URLSearchParams(location.search).get("term") || sessionStorage.getItem(termKey) || "current")}`}

          aria-label={
            showBadge
              ? item.id === "messages"
                ? `${label}, ${badgeCount} unread`
                : item.id === "meetings"
                  ? `${label}, ${badgeCount} need attention`
                  : tp("topbar.notificationsUnread", badgeCount)
              : undefined
          }
        >
          {icon}
          <span>{label}</span>
        </NavLink>
      );
    }

    return (
      <button
        className="nav-item"
        key={item.id}
        type="button"
        aria-haspopup={item.id === "logout" ? "dialog" : undefined}
        onClick={item.id === "logout" ? () => setConfirmLogout(true) : undefined}
      >
        {icon}
        <span>{label}</span>
      </button>
    );
  };

  return (
    <div className={`supervisor-shell ${routeClass}`}>
      <aside className="supervisor-sidebar" aria-label={t("nav.aria")}>
        <div className="brand-mark">
          <div>
            <LabAssistBrand size={22} />
            <span>{t("app.portal")}</span>
          </div>
        </div>

        <nav className="sidebar-nav">{primaryItems.map(renderItem)}</nav>

        <nav className="sidebar-nav sidebar-nav-bottom">{footerItems.map(renderItem)}</nav>
      </aside>

      <main className="dashboard-canvas">
        <LocalStorageNotice />
        {children ?? <Outlet />}
      </main>

      {confirmLogout ? <LogoutDialog onClose={() => setConfirmLogout(false)} /> : null}
    </div>
  );
}
