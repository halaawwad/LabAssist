import { useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Menu } from "lucide-react";
import { WorkspaceSidebar } from "@/components/WorkspaceSidebar";

/** The existing student workspace shell, shared by the live communication pages. */
export function LiveWorkspace({
  active,
  children,
}: {
  active: "Messages" | "Meetings";
  children: ReactNode;
}) {
  const [menu, setMenu] = useState(false);
  const navigate = useNavigate();
  return (
    <div
      className={`${active === "Messages" ? "messages-background" : "meetings-background"} min-h-screen`}
    >
      <div className="insight-shell">
        {menu && (
          <button
            className="fixed inset-0 z-30 bg-foreground/20 lg:hidden"
            aria-label="Close navigation overlay"
            onClick={() => setMenu(false)}
          />
        )}
        <WorkspaceSidebar
          active={active}
          open={menu}
          onClose={() => setMenu(false)}
          className="lg:sticky lg:top-4 lg:h-[calc(100vh-32px)]"
          onSelect={(label) => {
            if (label === "Dashboard") void navigate({ to: "/" });
            else if (label === "My Project") void navigate({ to: "/project" });
            else if (label === "3D Lab") void navigate({ to: "/lab" });
            else if (label === "Component Catalog") void navigate({ to: "/catalog" });
            else if (label === "Team") void navigate({ to: "/project", search: { tab: "team" } });
            else if (label === "Reports")
              void navigate({ to: "/project", search: { tab: "reports" } });
          }}
        />
        <main
          className={`insight-main ${active === "Messages" ? "messages-main" : "meetings-main"}`}
        >
          <button className="lg:hidden" aria-label="Open menu" onClick={() => setMenu(true)}>
            <Menu />
          </button>
          {children}
        </main>
      </div>
    </div>
  );
}
