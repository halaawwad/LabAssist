import {
  currentProjectTerm,
  projectReadOnly,
  semesterProjects,
  supervisedTerms,
} from "../../../../../shared/project-work/semesters";
import projectIllustration from "../../assets/supervisor-project-robot.png";
import { useState } from "react";
import { Plus } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { webClient } from "../../../../../shared/auth/web-session";
import { useSupervisedProjects } from "../../../../../shared/project-work/useSupervisedProjects";
import { useSupervisedLearningPlans } from "../../../../../shared/learning-hub/useSupervisedLearningPlans";
import { useI18n } from "../../i18n/i18nContext";
import { SupervisorTopBar } from "../../components/supervisor/SupervisorTopBar";
import { FeaturedProject } from "../../components/supervisor/projects/FeaturedProject";
import { OtherProjectsList } from "../../components/supervisor/projects/OtherProjectsList";
import { ProjectOverviewCard } from "../../components/supervisor/projects/ProjectOverviewCard";
import { UpcomingReviews } from "../../components/supervisor/projects/UpcomingReviews";
import { ProjectDetailsDialog } from "../../components/supervisor/projects/ProjectDetailsDialog";
import type { SupervisedProject } from "../../data/supervisor/projectsMockData";

export function AssignedProjects() {
  const client = webClient(import.meta.env);
  const {
    projects: allWorkspaces,
    loading,
    failed,
    reload,
  } = useSupervisedProjects(client, client.account?.id);
  const { plans: learningPlans } = useSupervisedLearningPlans(client);
  const { language, t } = useI18n();
  const copy = (en: string, ar: string) => (language === "ar" ? ar : en);
  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedId, setSelectedId] = useState<string>();
  const [details, setDetails] = useState(false);
  const linked = allWorkspaces.find((project) => project.id === searchParams.get("project"));
  const selectedTerm = searchParams.get("term") ?? linked?.term.id ?? "current";
  const workspaces = semesterProjects(allWorkspaces, selectedTerm);
  const terms = supervisedTerms(allWorkspaces);
  const currentName = terms
    .filter((term) =>
      allWorkspaces.some((project) => project.term.id === term.id && currentProjectTerm(project)),
    )
    .map((term) => term.name)
    .join(" · ");
  const termOptions = [
    {
      id: "current",
      label: currentName || copy("Current semester", "الفصل الحالي"),
      detail: copy("Current semester", "الفصل الحالي"),
    },
    ...terms.filter(term => !allWorkspaces.some(project => project.term.id===term.id && currentProjectTerm(project))).map((term) => ({
      id: term.id,
      label: term.name,
      detail: allWorkspaces.some(
        (project) => project.term.id === term.id && currentProjectTerm(project),
      )
        ? copy("Current semester", "الفصل الحالي")
        : copy("Previous semester · Read only", "فصل سابق · للقراءة فقط"),
    })),
  ];

  // Only values derivable from the server are displayed. Unavailable historical
  // deltas, project photos and review schedules never fall back to demo records.
  const projects: SupervisedProject[] = workspaces.map((project) => {
    const pending = project.tasks.filter((task) => task.status !== "DONE");
    const next = pending
      .filter((task) => task.dueOn)
      .sort((a, b) => a.dueOn!.localeCompare(b.dueOn!))[0];
    const today = new Date().toISOString().slice(0, 10);
    return {
      id: project.id,
      name: project.name || copy("Untitled project", "مشروع بلا اسم"),
      code: project.projectNumber || project.id,
      team: project.term.name,
      status: pending.some((task) => task.dueOn && task.dueOn < today)
        ? "Delayed"
        : project.status === "ON_HOLD" || pending.some((task) => task.needsHelp)
          ? "At Risk"
          : "On Track",
      progress: project.tasks.length
        ? Math.round((100 * (project.tasks.length - pending.length)) / project.tasks.length)
        : 0,
      weeklyChange: null,
      students: project.students.length,
      nextMilestone: next?.title ?? "—",
      milestoneDate: next?.dueOn ?? "",
      openIssues: project.issues.filter((issue) => issue.status !== "RESOLVED").length,
      image: projectIllustration,
      imageIsIllustration: true,
    };
  });
  const featured =
    projects.find(
      (project) => (project.id ?? project.code) === (searchParams.get("project") ?? selectedId),
    ) ?? projects[0];
  const workspace = featured ? workspaces[projects.indexOf(featured)] : undefined;
  return (
    <>
      <SupervisorTopBar
        semesterFilter={{
          value: termOptions.some(option=>option.id===selectedTerm) ? selectedTerm : "current",
          options: termOptions,
          onChange: (id) => {
            setSearchParams({ term: id }, { replace: true });
            setSelectedId(undefined);
            setDetails(false);
          },
        }}
      />
      <div className="mp-layout">
        <section className="mp-main" aria-labelledby="my-projects-title">
          <header className="mp-heading">
            <div>
              <h1 id="my-projects-title">{t("projects.title")}</h1>
              <p>{t("projects.subtitle")}</p>
            </div>
            <button
              className="new-project-button"
              type="button"
              disabled
              title={copy(
                "The department head creates project groups.",
                "رئيس القسم ينشئ مجموعات المشاريع.",
              )}
            >
              <Plus size={20} />
              <span>{t("projects.newProject")}</span>
            </button>
          </header>
          {loading && <p role="status">{copy("Loading projects…", "جارٍ تحميل المشاريع…")}</p>}
          {failed && (
            <p role="alert">
              {copy("Could not load projects.", "تعذّر تحميل المشاريع.")}{" "}
              <button type="button" onClick={() => void reload()}>
                {copy("Retry", "إعادة المحاولة")}
              </button>
            </p>
          )}
          {!loading && !failed && !featured && (
            <p>
              {copy(
                "No assigned projects in the selected semester.",
                "لا توجد مشاريع معيّنة في الفصل المحدد.",
              )}
            </p>
          )}
          {workspaces.length > 0 && workspaces.every((project) => projectReadOnly(project)) && (
            <p className="mp-archive-notice" role="status">
              {copy(
                "Previous or completed projects · Read only. All records remain available.",
                "مشاريع سابقة أو مكتملة · للقراءة فقط. جميع السجلات محفوظة.",
              )}
            </p>
          )}
          {featured && <FeaturedProject project={featured} onOpen={() => setDetails(true)} />}
          <OtherProjectsList
            projects={projects.filter((project) => project !== featured)}
            onSelect={(name, id) => {
              setSelectedId(id ?? projects.find((project) => project.name === name)?.id);
              setSearchParams(selectedTerm === "current" ? {} : { term: selectedTerm }, {
                replace: true,
              });
            }}
          />
        </section>
        <aside className="mp-side" aria-label={t("projects.summaryAria")}>
          <ProjectOverviewCard projects={projects} />
          <UpcomingReviews reviews={[]} />
        </aside>
      </div>
      {details && featured && workspace && (
        <ProjectDetailsDialog
          project={workspace}
          progress={featured.progress}
          milestone={featured.nextMilestone}
          dueOn={featured.milestoneDate}
          learningPlan={learningPlans[workspace.id]}
          onClose={() => setDetails(false)}
        />
      )}
    </>
  );
}
