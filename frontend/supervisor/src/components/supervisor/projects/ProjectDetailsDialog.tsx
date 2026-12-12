import { projectReadOnly } from "../../../../../../shared/project-work/semesters";
import { CalendarDays, CheckCircle2, Folder, ListTodo, Users } from "lucide-react";
import type { ProjectWorkspace } from "../../../../../../shared/contracts/project-work";
import type { SupervisorLearningPlan } from "../../../../../../shared/contracts/learning-hub";
import { currentAndOverdue } from "../../../../../../shared/learning-hub/client";
import { useI18n } from "../../../i18n/i18nContext";
import { ActionDialog } from "../tasks/ActionDialog";

export function ProjectDetailsDialog({
  project,
  progress,
  milestone,
  dueOn,
  learningPlan,
  onClose,
}: {
  project: ProjectWorkspace;
  progress: number;
  milestone: string;
  dueOn: string;
  /** Read-only approved Learning Hub plan of this project, when one exists. */
  learningPlan?: SupervisorLearningPlan;
  onClose: () => void;
}) {
  const { language } = useI18n();
  const copy = (en: string, ar: string) => (language === "ar" ? ar : en);
  const date = (value: string) =>
    value && !Number.isNaN(Date.parse(value))
      ? new Intl.DateTimeFormat(language === "ar" ? "ar-PS" : "en-GB", {
          day: "numeric",
          month: "short",
          year: "numeric",
        }).format(new Date(value + "T12:00:00"))
      : copy("No due date", "بدون موعد محدد");
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Hebron",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const done = project.tasks.filter((task) => task.status === "DONE").length;
  const statuses = {
    DRAFT: copy("Draft", "مسودة"),
    IN_PROGRESS: copy("In progress", "قيد التنفيذ"),
    ON_HOLD: copy("On hold", "متوقف مؤقتًا"),
    COMPLETED: copy("Completed", "مكتمل"),
    ARCHIVED: copy("Archived", "مؤرشف"),
  };
  const taskStatus = {
    TODO: copy("To do", "لم تبدأ"),
    IN_PROGRESS: copy("In progress", "قيد التنفيذ"),
    DONE: copy("Done", "مكتملة"),
  };
  const percent = Math.round(Math.max(0, Math.min(100, progress)));
  return (
    <ActionDialog
      className="project-details-dialog"
      title={project.name || copy("Untitled project", "مشروع بلا اسم")}
      description={[project.projectNumber, project.term.name].filter(Boolean).join(" · ")}
      icon={Folder}
      onClose={onClose}
    >
      {projectReadOnly(project) && (
        <p className="mp-archive-notice" role="status">
          {copy(
            "Read-only project · Saved records remain available.",
            "مشروع للقراءة فقط · جميع السجلات محفوظة.",
          )}
        </p>
      )}
      <section className="mpd-summary" aria-label={copy("Project summary", "ملخص المشروع")}>
        <div className="mpd-summary-line">
          <span className="mpd-eyebrow">{copy("PROJECT OVERVIEW", "نظرة على المشروع")}</span>
          <span className="mpd-status">{statuses[project.status]}</span>
        </div>
        <div className="mpd-progress-heading">
          <span>{copy("Overall progress", "التقدم الكلي")}</span>
          <strong>{percent}%</strong>
        </div>
        <div
          className="mpd-progress"
          role="progressbar"
          aria-label={copy("Overall progress", "التقدم الكلي")}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <span style={{ width: percent + "%" }} />
        </div>
        <div className="mpd-metrics">
          <span>
            <CheckCircle2 size={16} />
            {done} / {project.tasks.length} {copy("tasks complete", "مهام مكتملة")}
          </span>
          <span>
            <Users size={16} />
            {project.students.length} {copy("students", "طلاب")}
          </span>
          <span>
            <ListTodo size={16} />
            {project.issues.filter((issue) => issue.status !== "RESOLVED").length}{" "}
            {copy("open issues", "مشكلات مفتوحة")}
          </span>
          {learningPlan && (
            <span>
              <CalendarDays size={16} />
              {copy("Learning Hub", "مركز التعلم")} · {copy("Week", "الأسبوع")}{" "}
              {learningPlan.progress.currentWeek}/{learningPlan.progress.weekCount} ·{" "}
              {learningPlan.progress.completed}/{learningPlan.progress.total}{" "}
              {copy("plan tasks", "مهام الخطة")} ({learningPlan.progress.percent}%) ·{" "}
              {learningPlan.progress.overdue} {copy("overdue", "متأخرة")} ·{" "}
              {learningPlan.progress.daysRemaining} {copy("days left", "يومًا متبقية")}
            </span>
          )}
        </div>
      </section>
      <section className="mpd-card mpd-abstract">
        <h3>{copy("About the project", "عن المشروع")}</h3>
        <p>{project.abstract || copy("No abstract added yet.", "لم تتم إضافة ملخص بعد.")}</p>
      </section>
      <div className="mpd-columns">
        <section className="mpd-card">
          <h3>
            <Users size={17} />
            {copy("Project team", "فريق المشروع")}
          </h3>
          <div className="mpd-people">
            {project.students.map((member) => (
              <div className="mpd-person" key={member.id}>
                <span className="mpd-avatar" aria-hidden="true">
                  {member.name.trim().slice(0, 1)}
                </span>
                <div>
                  <strong dir="auto">{member.name}</strong>
                  <small>{copy("Student", "طالب")}</small>
                </div>
              </div>
            ))}
          </div>
          <div className="mpd-supervisors">
            <span className="mpd-eyebrow">{copy("SUPERVISION", "الإشراف")}</span>
            {project.supervisors.map((member) => (
              <strong dir="auto" key={member.id}>
                {member.name}
              </strong>
            ))}
          </div>
        </section>
        <section className="mpd-card mpd-milestone">
          <h3>
            <CalendarDays size={17} />
            {copy("Next milestone", "المرحلة التالية")}
          </h3>
          <strong className="mpd-milestone-title">
            {milestone === "—" ? copy("No upcoming milestone", "لا توجد مرحلة قادمة") : milestone}
          </strong>
          <div className="mpd-due">
            <span>{copy("Due date", "موعد التسليم")}</span>
            <strong>{date(dueOn)}</strong>
            {dueOn && dueOn < today && (
              <span className="mpd-overdue">{copy("Overdue", "متأخرة")}</span>
            )}
          </div>
        </section>
      </div>
      <section className="mpd-card">
        <h3>
          <ListTodo size={17} />
          {copy("Project tasks", "مهام المشروع")}
          <span className="mpd-count">{project.tasks.length}</span>
        </h3>
        {project.tasks.length ? (
          <ul className="mpd-tasks">
            {project.tasks.map((task) => (
              <li key={task.id}>
                <span
                  className={"mpd-task-dot " + (task.status === "DONE" ? "is-done" : "")}
                  aria-hidden="true"
                />
                <div>
                  <strong>{task.title}</strong>
                  <small>
                    {project.students.find((member) => member.id === task.assignedTo)?.name}
                    {task.dueOn ? " · " + date(task.dueOn) : ""}
                  </small>
                </div>
                <span className={"mpd-task-status status-" + task.status.toLowerCase()}>
                  {taskStatus[task.status]}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mpd-empty">{copy("No tasks added yet.", "لم تتم إضافة مهام بعد.")}</p>
        )}
        {learningPlan && (
          <>
            <span className="mpd-eyebrow">
              {copy("LEARNING HUB WEEKLY PLAN", "الخطة الأسبوعية · مركز التعلم")} ·{" "}
              {copy("Week", "الأسبوع")} {learningPlan.progress.currentWeek} ·{" "}
              {copy("Read only · self-reported", "للقراءة فقط · يسجّله الفريق")}
            </span>
            {currentAndOverdue(learningPlan.tasks, learningPlan.progress.currentWeek).length ? (
              <ul className="mpd-tasks">
                {currentAndOverdue(learningPlan.tasks, learningPlan.progress.currentWeek).map(
                  (task) => (
                    <li key={task.id}>
                      <span
                        className={"mpd-task-dot " + (task.status === "DONE" ? "is-done" : "")}
                        aria-hidden="true"
                      />
                      <div>
                        <strong dir="auto">
                          {task.key} · {task.title}
                        </strong>
                        <small>
                          {copy("Week", "الأسبوع")} {task.week}
                          {task.overdue && (
                            <span className="mpd-overdue">{copy("Overdue", "متأخرة")}</span>
                          )}
                        </small>
                      </div>
                      <span className={"mpd-task-status status-" + task.status.toLowerCase()}>
                        {taskStatus[task.status]}
                      </span>
                    </li>
                  ),
                )}
              </ul>
            ) : (
              <p className="mpd-empty">
                {copy("No plan tasks this week.", "لا توجد مهام في الخطة هذا الأسبوع.")}
              </p>
            )}
          </>
        )}
      </section>
    </ActionDialog>
  );
}
