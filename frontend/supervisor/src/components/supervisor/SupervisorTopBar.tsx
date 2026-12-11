import { supervisedTerms, currentProjectTerm } from "../../../../../shared/project-work/semesters";
import { WorkshopMapViewer } from "../../../../../shared/web/WorkshopMapViewer";
import { apiMode, webClient } from "../../../../../shared/auth/web-session";
import { useSupervisedProjects } from "../../../../../shared/project-work/useSupervisedProjects";
import { Bell, CalendarDays, ChevronDown, Map, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useI18n } from "../../i18n/i18nContext";
import { profileInitial, useAccount } from "../../state/supervisor/accountContext";
import { useNotifications } from "../../state/supervisor/notificationsContext";
import { ActionDialog } from "./tasks/ActionDialog";
import { interactionLabels } from "./interactionLabels";
import { supervisedProjects } from "../../data/supervisor/projectsMockData";
import { supervisedStudents } from "../../data/supervisor/studentsMockData";
import { progressProjects } from "../../data/supervisor/progressMockData";
import { weeklyTeamReports, reportWeeks } from "../../data/supervisor/weeklyReportsMockData";
import { readStored } from "../../state/storage";
import { useIssues } from "../../state/supervisor/issuesStore";
import "./interactions.css";

export function SupervisorTopBar({
  semesterFilter: providedSemesterFilter,
}: {
  semesterFilter?: {
    value: string;
    options: { id: string; label: string; detail?: string }[];
    onChange: (id: string) => void;
  };
} = {}) {
  const { t, tp, language } = useI18n();
  const location = useLocation();
  const real = apiMode(import.meta.env);
  const client = webClient(import.meta.env);
  const live = useSupervisedProjects(client, real ? client.account?.id : undefined);
  const semesterFilter =
    providedSemesterFilter ??
    (real
      ? {
          value: new URLSearchParams(location.search).get("term") || "current",
          options: [
            { id: "current", label: language === "ar" ? "الفصل الحالي" : "Current semester" },
            ...supervisedTerms(live.projects)
              .filter(
                (term) =>
                  !live.projects.some((p) => p.term.id === term.id && currentProjectTerm(p)),
              )
              .map((term) => ({
                id: term.id,
                label: term.name,
                detail:
                  language === "ar" ? "فصل سابق · للقراءة فقط" : "Previous semester · Read only",
              })),
          ],
          onChange: (id: string) =>
            navigate({ pathname: location.pathname, search: "?term=" + encodeURIComponent(id) }),
        }
      : undefined);
  const liveTargets = live.projects.flatMap((project) => {
    const route = `/supervisor/projects?project=${encodeURIComponent(project.id)}`;
    return [
      { label: `${project.name} · ${project.projectNumber ?? ""} · ${project.term.name}`, route },
      ...project.students.map((student) => ({ label: `${student.name} · ${project.name}`, route })),
      ...project.tasks.map((task) => ({ label: `${task.title} · ${project.name}`, route })),
      ...project.issues.map((issue) => ({ label: `${issue.title} · ${project.name}`, route })),
    ];
  });
  const l = interactionLabels[language];
  const { profile } = useAccount();
  const { unreadCount: demoUnreadCount } = useNotifications();
  const unreadCount = real ? 0 : demoUnreadCount;
  const [mapOpen, setMapOpen] = useState(false);
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<"search" | "semester" | null>(null);
  const [issues] = useIssues();
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        // Do not steal focus from an already open page dialog.
        if (document.querySelector("dialog[open]") && open !== "search") return;
        event.preventDefault();
        setOpen("search");
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [open]);
  const targets = [
    ...(
      [
        "dashboard",
        "projects",
        "students",
        "progress",
        "tasks",
        "issues",
        "reports",
        "meetings",
        "messages",
        "notifications",
        "profile",
        "settings",
      ] as const
    ).map((id) => ({ label: t(`nav.${id}`), route: `/supervisor/${id}` })),
    ...(real
      ? liveTargets
      : [
          ...readStored("projects.v1", supervisedProjects).map((p) => ({
            label: `${p.name} · ${p.code} · ${p.team ?? ""}`,
            route: `/supervisor/projects?project=${encodeURIComponent(p.code)}`,
          })),
          ...readStored("students.v1", supervisedStudents).map((s) => ({
            label: `${s.name} · ${s.universityId} · ${s.project}`,
            route: `/supervisor/students?student=${s.universityId}`,
          })),
          ...progressProjects.map((p) => ({
            label: `${p.code} · ${p.name}`,
            route: `/supervisor/progress?project=${p.code}`,
          })),
          ...weeklyTeamReports.map((r) => ({
            label: `${t("nav.reports")} · ${r.team.name} · ${r.team.projectName} · Week ${reportWeeks.find((w) => w.id === r.weekId)?.number}`,
            route: `/supervisor/reports?report=${r.id}`,
          })),
          ...issues.map((i) => ({
            label: `${t("nav.issues")} · ${i.title}`,
            route: `/supervisor/issues?issue=${encodeURIComponent(i.id)}`,
          })),
        ]),
  ];
  const results = targets
    .filter(
      (item, index, list) =>
        list.findIndex((other) => other.route === item.route && other.label === item.label) ===
        index,
    )
    .filter((item) => item.label.toLowerCase().includes(query.trim().toLowerCase()))
    .slice(0, 40);

  return (
    <>
      <div className="header-actions supervisor-topbar" aria-label={t("topbar.aria")}>
        <label className="search-box">
          <Search size={22} aria-hidden="true" />
          <input
            ref={searchRef}
            type="search"
            placeholder={t("topbar.searchPlaceholder")}
            title={l.searchHint}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                setOpen("search");
              }
            }}
          />
          <kbd>{t("topbar.shortcut")}</kbd>
        </label>

        {apiMode(import.meta.env) && (
          <button
            className="icon-button"
            type="button"
            aria-label={language === "ar" ? "خريطة الورشة" : "Workshop map"}
            onClick={() => setMapOpen(true)}
          >
            <Map size={22} />
          </button>
        )}
        <button
          className="icon-button notification-button"
          type="button"
          aria-label={
            unreadCount > 0
              ? tp("topbar.notificationsUnread", unreadCount)
              : t("topbar.notifications")
          }
          onClick={() => navigate("/supervisor/notifications")}
        >
          <Bell size={23} />
          {unreadCount > 0 ? <span aria-hidden="true" /> : null}
        </button>

        <button
          className="profile-pill"
          type="button"
          aria-label={t("topbar.openProfile")}
          onClick={() => navigate("/supervisor/profile")}
        >
          <span className="avatar">
            {profile.photo ? <img src={profile.photo} alt="" /> : profileInitial(profile.name)}
          </span>
          <ChevronDown size={19} />
        </button>

        <button
          className="semester-pill"
          type="button"
          aria-haspopup="dialog"
          onClick={() => setOpen("semester")}
        >
          <CalendarDays size={21} />
          <span>
            {semesterFilter
              ? semesterFilter.options.find((option) => option.id === semesterFilter.value)?.label
              : real
                ? (live.projects[0]?.term.name ?? "—")
                : t("topbar.semester")}
          </span>
          <ChevronDown size={18} />
        </button>
      </div>
      {mapOpen && (
        <WorkshopMapViewer
          env={import.meta.env}
          ar={language === "ar"}
          onClose={() => setMapOpen(false)}
        />
      )}
      {open === "search" && (
        <ActionDialog
          title={l.search}
          description={l.searchHint}
          icon={Search}
          onClose={() => {
            setOpen(null);
            searchRef.current?.focus();
          }}
        >
          <label className="dialog-field">
            <span>{l.search}</span>
            <input
              type="search"
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <ul className="supervisor-search-results">
            {results.map((item) => (
              <li key={`${item.route}:${item.label}`}>
                <button
                  className="dialog-secondary-button"
                  type="button"
                  onClick={() => {
                    setOpen(null);
                    navigate(item.route);
                  }}
                >
                  {item.label}
                </button>
              </li>
            ))}
          </ul>
          {!results.length && <p role="status">{l.empty}</p>}
        </ActionDialog>
      )}
      {open === "semester" && (
        <ActionDialog
          title={semesterFilter ? (language === "ar" ? "الفصل الدراسي" : "Semester") : l.semester}
          description={
            semesterFilter
              ? language === "ar"
                ? "اختاري الفصل لعرض مشاريعه. الفصول السابقة للقراءة فقط."
                : "Choose a semester to view its projects. Previous semesters are read only."
              : l.semesterInfo
          }
          icon={CalendarDays}
          onClose={() => setOpen(null)}
        >
          {semesterFilter ? (
            <div className="mp-semester-options">
              {semesterFilter.options.map((option) => (
                <button
                  key={option.id}
                  className="mp-semester-option"
                  type="button"
                  aria-pressed={option.id === semesterFilter.value}
                  onClick={() => {
                    semesterFilter.onChange(option.id);
                    setOpen(null);
                  }}
                >
                  <strong>{option.label}</strong>
                  {option.detail && <small>{option.detail}</small>}
                </button>
              ))}
            </div>
          ) : (
            <>
              <button
                className="dialog-primary-button"
                type="button"
                onClick={() => {
                  setOpen(null);
                  navigate("/supervisor/reports");
                }}
              >
                {l.reports}
              </button>
            </>
          )}
        </ActionDialog>
      )}
    </>
  );
}
