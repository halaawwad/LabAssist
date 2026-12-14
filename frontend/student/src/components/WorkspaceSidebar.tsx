import { useMeetingAttention } from "../../../../shared/auth/useMeetingAttention";
import { apiMode, logoutWeb } from "../../../../shared/auth/web-session";
import { useUnreadMessages } from "../../../../shared/auth/useUnreadMessages";
import { NotificationBell } from "@/components/NotificationsPanel";
import { LabAssistBrand } from "../../../../shared/web/LabAssistBrand";
import { useNavigate } from "@tanstack/react-router";
import {
  CalendarDays,
  Cpu,
  LayoutDashboard,
  FolderKanban,
  Box,
  CircuitBoard,
  Package,
  Users,
  BookOpen,
  MessageSquare,
  FileText,
  Settings,
  UserRound,
  X,
  LogOut,
  Map,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { endDemoSession, sharedLoginUrl } from "../../../../shared/web/demoSession";

const navigation = [
  { label: "Dashboard", icon: LayoutDashboard },
  { label: "My Project", icon: FolderKanban },
  { label: "Workshop Map", icon: Map },
  { label: "3D Lab", icon: Box },
  { label: "Component Catalog", icon: Cpu },
  { label: "My Circuits", icon: CircuitBoard },
  { label: "Inventory", icon: Package },
  { label: "Team", icon: Users },
  { label: "Learning Hub", icon: BookOpen },
  { label: "Messages", icon: MessageSquare },
  { label: "Meetings", icon: CalendarDays },
  { label: "Reports", icon: FileText },
  { label: "My Profile", icon: UserRound },
  { label: "Settings", icon: Settings },
];
export function WorkspaceSidebar({
  active,
  open,
  onClose,
  onSelect,
  className = "",
}: {
  active: string;
  open: boolean;
  onClose: () => void;
  onSelect: (label: string) => void;
  className?: string;
}) {
  const navigate = useNavigate();
  const unreadMessages = useUnreadMessages(import.meta.env);
  const meetingAttention = useMeetingAttention(import.meta.env, "student");
  return (
    <aside
      className={`glass-panel glass-strong workspace-sidebar fixed inset-y-2.5 left-2.5 z-40 flex w-[220px] shrink-0 flex-col rounded-[18px] px-2.5 py-3 lg:translate-x-0 ${open ? "translate-x-0" : "-translate-x-[110%]"} ${className}`}
    >
      <div className="flex items-center justify-between px-3 pb-5 pt-2 lg:pb-6">
        <div>
          <LabAssistBrand size={16} />
          <div className="text-[10px] font-medium text-muted-foreground">
            Build · Simulate · Learn
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="size-7 lg:hidden"
          aria-label="Close menu"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      <nav className="flex flex-col gap-1 overflow-y-auto" aria-label="Main navigation">
        {navigation.map(({ label, icon: Icon }) => (
          <Button
            key={label}
            variant="ghost"
            onClick={() => {
              onClose();
              if (label === "Workshop Map")
                window.dispatchEvent(new Event("labassist:workshop-map"));
              else if (label === "Dashboard") navigate({ to: "/" });
              else if (label === "My Project") navigate({ to: "/project" });
              else if (label === "3D Lab") navigate({ to: "/lab" });
              else if (label === "Component Catalog") navigate({ to: "/catalog" });
              else if (label === "Settings") navigate({ to: "/settings" });
              else if (label === "My Circuits") navigate({ to: "/circuits" });
              else if (label === "Inventory") navigate({ to: "/inventory" });
              else if (label === "Meetings") navigate({ to: "/meetings" });
              else if (label === "Reports") navigate({ to: "/reports" });
              else if (label === "Team") navigate({ to: "/team" });
              else if (label === "Learning Hub") navigate({ to: "/learning-hub" });
              else if (label === "Messages") navigate({ to: "/messages" });
              else if (label === "My Profile") navigate({ to: "/profile" });
              else onSelect(label);
            }}
            className={`h-10 w-full justify-start gap-3 rounded-[11px] px-3 text-[13px] font-medium shadow-none ${active === label ? "bg-mint text-mint-foreground hover:bg-mint" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"}`}
          >
            <Icon className="!size-[18px]" strokeWidth={2.2} />
            {label}
            {label === "Meetings" && meetingAttention > 0 && (
              <span
                aria-label={`${meetingAttention} meetings need attention`}
                className="ml-auto rounded-full bg-[#526443] px-2 text-xs text-white"
              >
                {meetingAttention}
              </span>
            )}
            {label === "Messages" && unreadMessages > 0 && (
              <span
                aria-label={`${unreadMessages} unread messages`}
                className="ml-auto rounded-full bg-[#526443] px-2 text-xs text-white"
              >
                {unreadMessages}
              </span>
            )}
          </Button>
        ))}
      </nav>
      <div className="workspace-notifications-footer">
        <NotificationBell sidebar />
        <Button
          variant="ghost"
          className="w-full justify-start gap-3 text-muted-foreground"
          onClick={() => {
            if (apiMode(import.meta.env)) {
              void logoutWeb(import.meta.env);
              return;
            }
            endDemoSession("student");
            window.location.assign(sharedLoginUrl("student", import.meta.env, true).href);
          }}
        >
          <LogOut size={18} /> Log out
        </Button>
      </div>
    </aside>
  );
}
