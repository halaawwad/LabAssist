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
import { webClient } from "../../../../../shared/auth/web-session";
import { liveProgressEntry } from "../../../../../shared/learning-hub/supervision";
import { useSupervisedLearningPlans } from "../../../../../shared/learning-hub/useSupervisedLearningPlans";

export function Progress() {
  const { t, language } = useI18n();
  const scope = useSemesterProjects();
  const weekly = useWeeklyReviewApi(scope.real);
  // API mode: approved Learning Hub plans add the weekly plan progress, stage and summary chip.
  const { plans } = useSupervisedLearningPlans(webClient(import.meta.env), scope.real);
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Hebron" }).format(new Date());
  const projects: ProjectProgress[] = scope.real
    ? scope.projects.map((p) => {
        const plan = plans[p.id];
        const entry = liveProgressEntry(p, plan, language === "ar");
        const taskOverdue = p.tasks.some((t) => t.status !== "DONE" && t.dueOn && t.dueOn < today);
        return {
          ...entry,
          status: entry.status === "Delayed" || taskOverdue ? "Delayed" : entry.status,
          weeklyProgress: plan
            ? entry.weeklyProgress
            : weekly.weeklyTeamReports
                .filter((r) => r.team.id === p.id)
                .sort((a, b) => a.submittedOn.localeCompare(b.submittedOn))
                .map((r) => r.progress),
          milestoneStage:
            p.status === "COMPLETED" || p.status === "ARCHIVED" ? 5 : plan ? entry.milestoneStage : -1,
        };
      })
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
        <header className="progress-page-header">
          <h1>{t("progress.title")}</h1>
          <SupervisorTopBar />
        </header>
        <p role={scope.failed ? "alert" : "status"}>
          {scope.loading
            ? language === "ar" ? "جارٍ تحميل المشاريع…" : "Loading projects…"
            : scope.failed
              ? language === "ar" ? "تعذّر تحميل المشاريع." : "Could not load projects."
              : language === "ar" ? "لا توجد مشاريع مُسندة في هذا الفصل." : "No assigned projects in this semester."}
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
