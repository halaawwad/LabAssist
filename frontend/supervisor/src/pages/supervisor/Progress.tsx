import { useWeeklyReviewApi } from "./useWeeklyReviewApi";
import { useSemesterProjects } from "../../state/supervisor/useSemesterProjects";
import type { ProjectProgress } from "../../data/supervisor/progressMockData";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { SupervisorTopBar } from "../../components/supervisor/SupervisorTopBar";
import { MilestoneTracker } from "../../components/supervisor/progress/MilestoneTracker";
import { ProgressEvidencePanel } from "../../components/supervisor/progress/ProgressEvidencePanel";
import { ProgressHeroCard } from "../../components/supervisor/progress/ProgressHeroCard";
import { ProgressOverviewPanel } from "../../components/supervisor/progress/ProgressOverviewPanel";
import { ProgressProjectList } from "../../components/supervisor/progress/ProgressProjectList";
import { ProjectStudentsPanel } from "../../components/supervisor/progress/ProjectStudentsPanel";
import { SupervisorNotePanel } from "../../components/supervisor/progress/SupervisorNotePanel";
import { progressProjects } from "../../data/supervisor/progressMockData";
import { useI18n } from "../../i18n/i18nContext";

export function Progress() {
  const { t } = useI18n();
  const scope = useSemesterProjects();
  const weekly = useWeeklyReviewApi(scope.real);
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Hebron" }).format(new Date());
  const projects: ProjectProgress[] = scope.real
    ? scope.projects.map((p) => ({
        code: p.projectNumber || p.id,
        name: p.name,
        status: p.tasks.some((t) => t.status !== "DONE" && t.dueOn && t.dueOn < today)
          ? "Delayed"
          : p.issues.some((i) => i.status !== "RESOLVED")
            ? "Attention"
            : "On Track",
        finalDeadline: "",
        students: p.students.map((s) => ({
          name: s.name,
          initials: s.name
            .split(/\s+/)
            .map((n) => n[0])
            .slice(0, 2)
            .join(""),
          universityId: s.universityNumber || "—",
        })),
        weeklyProgress: weekly.weeklyTeamReports
          .filter((r) => r.team.id === p.id)
          .sort((a, b) => a.submittedOn.localeCompare(b.submittedOn))
          .map((r) => r.progress),
        milestoneStage: p.status === "COMPLETED" || p.status === "ARCHIVED" ? 5 : -1,
        evidence: [],
        issues: p.issues
          .filter((i) => i.status !== "RESOLVED")
          .map((i) => ({ title: i.title, detail: i.description })),
        note: "",
      }))
    : progressProjects;
  // `?project=CODE` (used by notifications) preselects a project.
  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedCode, setSelectedCode] = useState(() => searchParams.get("project") ?? "");
  const requestedProject = searchParams.get("project");
  const project =
    projects.find((item) => item.code === (requestedProject ?? selectedCode)) ?? projects[0];
  const selectProject = (code: string) => {
    setSelectedCode(code);
    if (searchParams.has("project"))
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.delete("project");
          return next;
        },
        { replace: true },
      );
  };

  if (!project)
    return (
      <div className="progress-page">
        <SupervisorTopBar />
        <p role="status">
          {scope.loading ? "Loading projects…" : "No assigned projects in this semester."}
        </p>
      </div>
    );

  return (
    <div className="progress-page">
      <header className="progress-page-header">
        <h1>{t("progress.title")}</h1>
        <SupervisorTopBar />
      </header>

      <div className="progress-layout">
        <ProgressProjectList
          projects={projects}
          selectedCode={project.code}
          onSelect={selectProject}
        />

        <div className="progress-main-column">
          <ProgressHeroCard project={project} />
          <ProgressOverviewPanel project={project} />
          <MilestoneTracker currentStage={project.milestoneStage} />
        </div>

        <aside
          className="progress-side-column"
          aria-label={t("progress.detailsAria", { code: project.code })}
        >
          <ProjectStudentsPanel students={project.students} />
          <ProgressEvidencePanel project={project} />
          <SupervisorNotePanel
            key={project.code}
            note={project.note}
            projectCode={project.code}
            readOnly={scope.real && scope.term !== "current"}
          />
        </aside>
      </div>
    </div>
  );
}
