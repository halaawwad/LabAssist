import projectIllustration from "../../assets/supervisor-project-robot.png";
import { useState } from "react";
import { Folder, Plus } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { webClient } from "../../../../../shared/auth/web-session";
import { useSupervisedProjects } from "../../../../../shared/project-work/useSupervisedProjects";
import { useI18n } from "../../i18n/i18nContext";
import { SupervisorTopBar } from "../../components/supervisor/SupervisorTopBar";
import { FeaturedProject } from "../../components/supervisor/projects/FeaturedProject";
import { OtherProjectsList } from "../../components/supervisor/projects/OtherProjectsList";
import { ProjectOverviewCard } from "../../components/supervisor/projects/ProjectOverviewCard";
import { UpcomingReviews } from "../../components/supervisor/projects/UpcomingReviews";
import { ActionDialog } from "../../components/supervisor/tasks/ActionDialog";
import type { SupervisedProject } from "../../data/supervisor/projectsMockData";

export function AssignedProjects() {
  const client = webClient(import.meta.env);
  const {
    projects: workspaces,
    loading,
    failed,
    reload,
  } = useSupervisedProjects(client, client.account?.id);
  const { language, t } = useI18n();
  const copy = (en: string, ar: string) => (language === "ar" ? ar : en);
  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedId, setSelectedId] = useState<string>();
  const [details, setDetails] = useState(false);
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
    projects.find((project) => (project.id ?? project.code) === (searchParams.get("project") ?? selectedId)) ??
    projects[0];
  const workspace = featured ? workspaces[projects.indexOf(featured)] : undefined;
  return (
    <>
      <SupervisorTopBar />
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
            <p>{copy("No assigned projects this term.", "لا توجد مشاريع معيّنة لهذا الفصل.")}</p>
          )}
          {featured && <FeaturedProject project={featured} onOpen={() => setDetails(true)} />}
          <OtherProjectsList
            projects={projects.filter((project) => project !== featured)}
            onSelect={(name, id) => {
              setSelectedId(id ?? projects.find((project) => project.name === name)?.id);
              setSearchParams({}, { replace: true });
            }}
          />
        </section>
        <aside className="mp-side" aria-label={t("projects.summaryAria")}>
          <ProjectOverviewCard projects={projects} />
          <UpcomingReviews reviews={[]} />
        </aside>
      </div>
      {details && featured && workspace && (
        <ActionDialog
          title={featured.name}
          description={`${featured.code} · ${featured.team ?? ""}`}
          icon={Folder}
          onClose={() => setDetails(false)}
        >
          <p>
            {featured.progress}% · {workspace.status}
          </p>
          <p>{workspace.abstract}</p>
          <p>
            {copy("Next milestone", "المرحلة التالية")}: {featured.nextMilestone}
          </p>
          <p>
            {copy("Due date", "تاريخ الاستحقاق")}: {featured.milestoneDate || "—"}
          </p>
          <p>
            {copy("Students", "الطلاب")}:{" "}
            {workspace.students.map((member) => member.name).join(" · ")}
          </p>
          <p>
            {copy("Supervisors", "المشرفون")}:{" "}
            {workspace.supervisors.map((member) => member.name).join(" · ")}
          </p>
          <p>
            {t("dashboard.stats.issues.label")}: {featured.openIssues}
          </p>
          <ul>
            {workspace.tasks.map((task) => (
              <li key={task.id}>
                {task.title} · {task.status}
              </li>
            ))}
          </ul>
        </ActionDialog>
      )}
    </>
  );
}
