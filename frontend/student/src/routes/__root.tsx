import { LocalStorageNotice } from "../../../../shared/web/LocalStorageNotice";
import { NotificationsProvider } from "@/lib/notifications";
import labAssistIcon from "../../../../shared/web/labassist-mark.svg";
import { StudentDemoSession } from "@/components/StudentDemoSession";
import { NotificationsPanel } from "@/components/NotificationsPanel";
import { StudentWorkshopMap } from "@/components/StudentWorkshopMap";
import { PartRequestsProvider } from "@/lib/partRequests";
import { StudentSettingsProvider } from "@/lib/studentSettings";
import { ReportsProvider } from "@/lib/reports";
import { MessagesProvider } from "@/lib/messages";
import { ProjectImageProvider } from "@/components/ProjectMedia";
import { ProjectWorkspaceProvider } from "@/lib/projectWorkspace";
import { StudentProfileProvider } from "@/lib/studentProfile";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { type ReactNode } from "react";

import appCss from "../styles.css?url";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "LabAssist" },
      { name: "description", content: "Student hardware project workspace" },
      { property: "og:title", content: "LabAssist" },
      { property: "og:description", content: "Student hardware project workspace" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700;800&display=swap",
      },
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: labAssistIcon, type: "image/svg+xml" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <LocalStorageNotice />
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const login = useRouterState({
    select: (state) =>
      ["/login", "/activate", "/reset-password"].includes(
        state.location.pathname.replace(/\/$/, ""),
      ),
  });
  // Noor's page needs no workspace providers. The hidden handoff must not mount
  // a second copy of them and write any Student demo records in its iframe.
  if (login) return <Outlet />;

  return (
    <StudentDemoSession>
      <QueryClientProvider client={queryClient}>
        <PartRequestsProvider>
          <StudentSettingsProvider>
            <ReportsProvider>
              <MessagesProvider>
                <StudentProfileProvider>
                  <ProjectWorkspaceProvider>
                    <ProjectImageProvider>
                      <NotificationsProvider>
                        <Outlet />
                        <NotificationsPanel />
                        <StudentWorkshopMap />
                      </NotificationsProvider>
                    </ProjectImageProvider>
                  </ProjectWorkspaceProvider>
                </StudentProfileProvider>
              </MessagesProvider>
            </ReportsProvider>
          </StudentSettingsProvider>
        </PartRequestsProvider>
      </QueryClientProvider>
    </StudentDemoSession>
  );
}
