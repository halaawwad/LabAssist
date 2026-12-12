import type { ProjectWorkspace } from "../contracts/project-work";
import type { SupervisorLearningPlan } from "../contracts/learning-hub";
import { planStage } from "./client";

/**
 * Maps a supervised project and its approved Learning Hub plan onto the existing supervisor progress card shape
 * (web and mobile), replacing demo values with authorized data. Weekly values come from the plan; issues stay
 * the project's own records. Learning Hub tasks are summarized separately from project-work tasks.
 */
export function liveProgressEntry(project: ProjectWorkspace, plan: SupervisorLearningPlan | undefined, ar = false) {
  const openIssues = project.issues.filter((issue) => issue.status !== "RESOLVED");
  const status: "On Track" | "Attention" | "Delayed" = plan?.progress.overdue
    ? "Delayed"
    : openIssues.length || project.tasks.some((task) => task.needsHelp && task.status !== "DONE")
      ? "Attention"
      : "On Track";
  return {
    id: project.id,
    code: project.projectNumber || project.id.slice(0, 8),
    name: project.name || (ar ? "مشروع بلا اسم" : "Untitled project"),
    status,
    finalDeadline: plan?.endsOn ?? project.term.endsOn ?? "",
    students: project.students.map((student) => ({
      name: student.name,
      initials: student.name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0])
        .join("")
        .toUpperCase(),
      universityId: student.universityNumber ?? "",
    })),
    weeklyProgress: plan?.progress.weekly ?? [],
    milestoneStage: plan ? planStage(plan) : 0,
    evidence: [] as { title: string; date: string; photo: string }[],
    issues: openIssues.map((issue) => ({ title: issue.title, detail: issue.description })),
    note: "",
    // Short: the existing ring and chart already show completion; the chip adds week, overdue work and time left.
    learningSummary: plan
      ? ar
        ? `مركز التعلم · الأسبوع ${plan.progress.currentWeek}/${plan.progress.weekCount} · ${plan.progress.overdue} متأخرة · ${plan.progress.daysRemaining} يومًا متبقية`
        : `Learning Hub · Week ${plan.progress.currentWeek}/${plan.progress.weekCount} · ${plan.progress.overdue} overdue · ${plan.progress.daysRemaining} days left`
      : ar
        ? "لا توجد خطة أسبوعية معتمدة في مركز التعلم بعد"
        : "No approved Learning Hub weekly plan yet",
  };
}
