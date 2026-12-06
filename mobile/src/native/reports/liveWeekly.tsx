import { currentProjectTerm, projectReadOnly } from "../../../../shared/project-work/semesters";
import { useState, type ReactNode } from "react";
import { View } from "react-native";
import { AppText, Button } from "@/components";
import { Panel, kit, useCopy } from "@/components/MobileKit";
import { authClient } from "@/features/auth/client";
import { useNativeSession } from "@/state/NativeSession";
import { useLiveProject } from "../../../../shared/project-work/useLiveProject";
import {
  useWeeklyReports,
  type WeeklyContent,
  type WeeklyVersionHint,
} from "../../../../shared/reports/useWeeklyReports";
import { useSupervisedWeekly } from "../../../../shared/reports/useSupervisedWeekly";
import type { ProjectWorkspace } from "../../../../shared/contracts/project-work";
import type {
  Report,
  Project,
  User,
  Task,
  Workspace,
  Action,
  ReportAttachment,
} from "@/domain/workspace";
import { WeeklyReportEditor } from "./WeeklyReportEditor";
export type LiveReportsData = {
  state: Pick<Workspace, "reports" | "projects" | "users" | "tasks">;
  actorId: string;
  error: string;
  act: (action: Action) => Promise<boolean>;
  loading?: boolean;
  refreshReports?: () => void;
  setReportWindow?: (projectId: string, isOpen: boolean) => Promise<boolean>;
};
const blank = (): WeeklyContent => ({
  work: "",
  progress: 0,
  progressNote: "",
  tasks: "",
  hasDelays: false,
  delayReason: "",
  delayAction: "",
  problems: "",
  plan: "",
  attachments: [],
});
export const fieldsOf = (content: WeeklyContent) => ({
  completed: content.work,
  progress: content.progressNote,
  progressPercent: String(content.progress),
  tasks: content.tasks,
  hasDelays: String(content.hasDelays),
  delays: content.delayReason,
  recovery: content.delayAction,
  problems: content.problems,
  plan: content.plan,
});
const contentOf = (
  fields: Record<string, string>,
  attachments: ReportAttachment[],
): WeeklyContent => ({
  work: fields.completed ?? "",
  progress: Number(fields.progressPercent ?? 0),
  progressNote: fields.progress ?? "",
  tasks: fields.tasks ?? "",
  hasDelays: fields.hasDelays === "true",
  delayReason: fields.delays ?? "",
  delayAction: fields.recovery ?? "",
  problems: fields.problems ?? "",
  plan: fields.plan ?? "",
  attachments: attachments.map((file) => ({ file_id: file.id })),
});
function projectOf(p: ProjectWorkspace): Project {
  return {
    id: p.id,
    title: p.name,
    description: p.abstract,
    termId: p.term.id,
    termName: p.term.name,
    currentTerm: currentProjectTerm(p),
    readOnly: projectReadOnly(p),
    studentIds: p.students.map((m) => m.id),
    supervisorIds: p.supervisors.map((m) => m.id),
    table: "",
    budget: 0,
    finalOpen: false,
    presentationOpen: false,
  };
}
function usersOf(p: ProjectWorkspace): User[] {
  return [
    ...p.students.map((m) => ({
      id: m.id,
      name: m.name,
      role: "student" as const,
      email: "",
      bio: "",
      ...(m.universityNumber ? { universityNumber: m.universityNumber } : {}),
    })),
    ...p.supervisors.map((m) => ({
      id: m.id,
      name: m.name,
      role: "supervisor" as const,
      email: "",
      bio: "",
    })),
  ];
}
function tasksOf(p: ProjectWorkspace): Task[] {
  return p.tasks.map((task) => ({
    id: task.id,
    projectId: p.id,
    title: task.title,
    ownerId: task.assignedTo,
    done: task.status === "DONE",
    createdAt: "",
    ...(task.dueOn ? { dueDate: task.dueOn } : {}),
  }));
}
export function LiveWeeklyStudent() {
  const { account } = useNativeSession(),
    t = useCopy(),
    live = useLiveProject(authClient, account?.id),
    project = live.project;
  const api = useWeeklyReports(authClient, project?.id, account?.id),
    [selected, setSelected] = useState("");
  const today = new Date().toISOString().slice(0, 10);
  const selectedPeriod =
    api.periods.find((p) => p.weekStart === selected) ??
    api.periods.filter((p) => p.weekStart <= today).at(-1) ??
    api.periods[0];
  const attached = (content: WeeklyContent): ReportAttachment[] =>
    (content.attachments ?? []).flatMap((ref) => {
      const f = api.files[ref.file_id];
      return f ? [{ id: f.id, name: f.name, mime: f.mime, uri: f.url }] : [];
    });
  const views: Report[] = api.periods
    .filter(
      (period) =>
        period.id === selectedPeriod?.id || api.documents.some((doc) => doc.periodId === period.id),
    )
    .map((period) => {
      const doc = api.documents.find((d) => d.periodId === period.id),
        sub = doc?.submissions.find((s) => s.state === "SUBMITTED"),
        snapshot = sub ? api.opened[sub.id] : undefined,
        content =
          doc?.state === "DRAFT"
            ? (doc.draft ?? blank())
            : (snapshot?.content ?? doc?.draft ?? blank());
      const last = snapshot?.feedback.at(-1);
      return {
        id: doc?.id ?? "period:" + period.id,
        projectId: project?.id ?? "",
        kind: "weekly",
        week: period.weekNumber,
        status:
          doc?.state === "DRAFT" || !doc
            ? "draft"
            : last?.decision === "NEEDS_CHANGES"
              ? "changes"
              : doc.state === "REVIEWED"
                ? "reviewed"
                : "submitted",
        fields: fieldsOf(content),
        template: "margin",
        color: "#526443",
        openedBy: sub?.firstViewedBy ? [sub.firstViewedBy] : [],
        attachments: attached(content),
        ...(doc?.savedAt ? { savedAt: doc.savedAt } : {}),
        ...(sub ? { submittedAt: sub.submittedAt } : {}),
        feedback: (snapshot?.feedback ?? []).map((f) => ({
          id: f.id,
          authorId: f.createdBy,
          body: f.body,
          section: "",
          createdAt: f.createdAt,
          submissionId: sub!.id,
        })),
        ...(doc?.editableDraft
          ? {
              editableDraft: {
                fields: fieldsOf(doc.editableDraft.content),
                attachments: attached(doc.editableDraft.content),
                savedAt: doc.editableDraft.savedAt,
              },
            }
          : {}),
      };
    });
  const report = views.find((r) => r.week === selectedPeriod?.weekNumber);
  async function act(action: Action, hint?: WeeklyVersionHint) {
    if (action.type === "weekly.create") {
      const period = api.periods.find((p) => p.weekNumber === action.week);
      if (!period) return false;
      if (api.documents.some((d) => d.periodId === period.id)) {
        setSelected(period.weekStart);
        return true;
      }
      const saved = await api.save(period.weekStart, blank());
      if (saved) setSelected(period.weekStart);
      return saved;
    }
    if (!selectedPeriod) return false;
    if (action.type === "report.save")
      return api.save(
        selectedPeriod.weekStart,
        contentOf(action.fields, action.attachments ?? []),
        hint,
      );
    if (action.type === "report.publish")
      return api.submit(
        selectedPeriod.weekStart,
        contentOf(action.fields, action.attachments ?? []),
        hint,
      );
    if (action.type === "report.withdraw") return api.withdraw(selectedPeriod.weekStart);
    return false;
  }
  if (live.loading || api.loading)
    return <AppText>{t("Loading reports…", "جارٍ تحميل التقارير…")}</AppText>;
  if (!project || !report || !selectedPeriod)
    return (
      <Panel title={t("Weekly report", "التقرير الأسبوعي")}>
        <AppText>
          {api.error ||
            t(
              "No reporting period is configured for this project.",
              "لم يتم إعداد فترة تقارير لهذا المشروع.",
            )}
        </AppText>
        <Button
          title={t("Retry", "إعادة المحاولة")}
          onPress={() => {
            void live.reload();
            void api.reload();
          }}
        />
      </Panel>
    );
  return (
    <View style={kit.stack}>
      <AppText variant="caption">
        {t(
          "Weekly updates are optional. Share an update when you have progress to report.",
          "التقارير الأسبوعية اختيارية؛ ارفعوا تحديثًا لما يكون عندكم تقدم تشاركوه.",
        )}
      </AppText>
      <WeeklyReportEditor
        key={report.id}
        report={report}
        onSelect={(id) => {
          const chosen = views.find((r) => r.id === id);
          const period = api.periods.find((p) => p.weekNumber === chosen?.week);
          if (period) setSelected(period.weekStart);
        }}
        live={{
          state: {
            projects: [projectOf(project)],
            users: usersOf(project),
            tasks: tasksOf(project),
            reports: views,
          },
          error: api.error,
          act,
          upload: api.upload,
          version: () => api.versionFor(selectedPeriod.weekStart),
        }}
      />
    </View>
  );
}
export function LiveWeeklySupervisor({ render }: { render: (data: LiveReportsData) => ReactNode }) {
  const { account } = useNativeSession(),
    api = useSupervisedWeekly(authClient, account?.id);
  const reports: Report[] = api.entries.map((entry) => {
    const c = entry.opened?.content ?? {
      ...blank(),
      work: entry.submission.summary ?? "",
      progress: entry.submission.progress ?? 0,
    };
    return {
      id: entry.id,
      projectId: entry.project.id,
      kind: "weekly",
      week: entry.period.weekNumber,
      status:
        entry.submission.reviewDecision === "NEEDS_CHANGES"
          ? "changes"
          : entry.submission.reviewDecision === "REVIEWED"
            ? "reviewed"
            : "submitted",
      fields: fieldsOf(c),
      template: "margin",
      color: "#526443",
      submittedAt: entry.submission.submittedAt,
      openedBy: entry.submission.firstViewedBy ? [entry.submission.firstViewedBy] : [],
      attachments: entry.files.map((file) => ({
        id: file.id,
        name: file.name,
        mime: file.mime,
        uri: file.url,
      })),
      feedback: (entry.opened?.feedback ?? []).map((f) => ({
        id: f.id,
        authorId: f.createdBy,
        body: f.body,
        section: "",
        createdAt: f.createdAt,
        submissionId: entry.id,
      })),
    };
  });
  const state = {
    projects: api.projects.map(projectOf),
    users: [...new Map(api.projects.flatMap(usersOf).map((user) => [user.id, user])).values()],
    tasks: api.projects.flatMap(tasksOf),
    reports,
  };
  async function act(action: Action) {
    if (action.type === "report.view") return api.open(action.id);
    if (action.type === "report.review")
      return api.review(
        action.id,
        action.body,
        action.status === "changes" ? "NEEDS_CHANGES" : "REVIEWED",
      );
    return false;
  }
  return <>{render({ state, actorId: account?.id ?? "", error: api.error, act })}</>;
}
