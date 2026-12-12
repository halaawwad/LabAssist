import { projectReadOnly } from "../../../../../shared/project-work/semesters";
import { webClient } from "../../../../../shared/auth/web-session";
import { useSupervisedWeekly } from "../../../../../shared/reports/useSupervisedWeekly";
import type {
  ReportTeam,
  ReportWeek,
  WeeklyTeamReport,
} from "../../data/supervisor/weeklyReportsMockData";
export function useWeeklyReviewApi(active: boolean) {
  const client = active ? webClient(import.meta.env) : null,
    api = useSupervisedWeekly(client, client?.account?.id);
  const reportTeams: ReportTeam[] = api.projects.map((p) => ({
    id: p.id,
    supervisorIds: p.supervisors.map((s) => s.id),
    name: p.projectNumber || p.name,
    initials: (p.projectNumber || p.name).slice(0, 2),
    projectCode: p.projectNumber || p.id,
    projectName: p.name,
    members: p.students.map((m) => ({
      name: m.name,
      initials: m.name
        .split(/\s+/)
        .slice(0, 2)
        .map((s) => s[0])
        .join(""),
      universityId: m.universityNumber || m.id,
    })),
  }));
  const reportWeeks: ReportWeek[] = api.periods.map((period) => {
    const end = new Date(period.weekStart + "T12:00:00Z");
    end.setUTCDate(end.getUTCDate() + 6);
    return {
      id: period.id,
      number: period.weekNumber,
      start: period.weekStart,
      end: end.toISOString().slice(0, 10),
    };
  });
  const weeklyTeamReports: WeeklyTeamReport[] = api.entries.map((entry) => {
    const content = entry.opened?.content,
      team = reportTeams.find((t) => t.id === entry.project.id)!;
    return {
      id: entry.id,
      weekId: entry.period.id,
      team,
      submittedOn: entry.submission.submittedAt.slice(0, 10),
      progress: content?.progress ?? entry.submission.progress ?? 0,
      status:
        entry.submission.reviewDecision === "NEEDS_CHANGES"
          ? "revision"
          : entry.submission.reviewDecision === "REVIEWED"
            ? "reviewed"
            : "pending",
      tasksDone: entry.project.tasks.filter((t) => t.status === "DONE").length,
      tasksTotal: entry.project.tasks.length,
      issuesOpen: entry.project.issues.filter((i) => i.status !== "RESOLVED").length,
      summary: content
        ? [
            content.work,
            content.progressNote,
            content.tasks,
            content.hasDelays ? content.delayReason : "",
            content.delayAction,
            content.problems,
          ]
            .filter(Boolean)
            .join("\n\n")
        : (entry.submission.summary ?? ""),
      nextSteps: content?.plan.split("\n").filter(Boolean) ?? [],
      files: entry.files.map((f) => ({ id: f.id, name: f.name, size: "", url: f.url })),
      feedback: (entry.opened?.feedback ?? []).map((f) => ({
        id: f.id,
        submissionId: entry.id,
        supervisorId: f.createdBy,
        from: f.createdBy === client?.account?.id ? "me" : (f.createdByName || "Supervisor"),
        text: f.body,
        date: f.createdAt.slice(0, 10),
      })),
      detectedIssues: [],
      live: true,
      readOnly: projectReadOnly(entry.project),
    };
  });
  const today = new Date().toISOString().slice(0, 10);
  const latestWeek = reportWeeks.find((w) => w.id === api.entries[0]?.period.id) ??
    reportWeeks.filter((w) => w.start <= today).at(-1) ??
    reportWeeks[0] ?? { id: "", number: 0, start: "", end: "" };
  return { ...api, reportTeams, reportWeeks, weeklyTeamReports, latestWeek };
}
