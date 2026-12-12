import { webClient } from "../../../../shared/auth/web-session";
import { useWeeklyReports, type WeeklyContent } from "../../../../shared/reports/useWeeklyReports";
import { blankWeekly, type WeeklyReport, type WeeklyFields } from "./reports";
export function weeklyFields(content: WeeklyContent): WeeklyFields {
  const { attachments: _, ...fields } = content;
  return fields;
}
export function useWeeklyApi(projectId: string | undefined, active: boolean) {
  const client = active ? webClient(import.meta.env) : null;
  const api = useWeeklyReports(client, projectId, client?.account?.id);
  const weekly: Record<string, WeeklyReport> = {};
  const attachments = (content: WeeklyContent | null | undefined) =>
    (content?.attachments ?? []).flatMap((ref) => {
      const file = api.files[ref.file_id];
      return file
        ? [{ id: file.id, name: file.name, url: file.url, image: file.mime.startsWith("image/") }]
        : [];
    });
  for (const doc of api.documents) {
    const period = api.periods.find((p) => p.id === doc.periodId);
    if (!period) continue;
    const active = doc.submissions.find((sub) => sub.state === "SUBMITTED");
    const opened = active ? api.opened[active.id] : undefined;
    const lastFeedback = opened?.feedback.at(-1);
    const lastDecision = opened?.feedback.filter((f) => f.decision).at(-1);
    const feedbackHistory = (opened?.feedback ?? []).map((f) => ({
      id: f.id,
      name: f.createdByName || "Supervisor",
      date: new Date(f.createdAt).toLocaleString("en-US", {
        timeZone: "Asia/Hebron",
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }),
      text: f.body,
      status: f.decision === "NEEDS_CHANGES" ? ("Needs Changes" as const) : ("Reviewed" as const),
    }));
    const content = doc.state === "DRAFT" ? doc.draft : (opened?.content ?? doc.draft);
    const record: WeeklyReport = {
      ...blankWeekly(period.weekStart, 0),
      ...(projectId ? { projectId } : {}),
      serverRevision: doc.revision,
      editableServerRevision: doc.editableDraft?.revision ?? 0,
      fields: content ? weeklyFields(content) : blankWeekly(period.weekStart, 0).fields,
      status:
        doc.state === "DRAFT"
          ? "Draft"
          : lastDecision?.decision === "NEEDS_CHANGES"
            ? "Needs Changes"
            : doc.state === "REVIEWED" || lastFeedback?.decision === "REVIEWED"
              ? "Reviewed"
              : "Submitted",
      ...(doc.savedAt ? { savedAt: doc.savedAt } : {}),
      ...(active ? { submittedAt: active.submittedAt, submittedVersionId: active.versionId } : {}),
      ...(active?.firstViewedAt ? { firstViewedAt: active.firstViewedAt } : {}),
      attachments: attachments(content),
      versions: doc.submissions.flatMap((sub) => {
        const snapshot = api.opened[sub.id];
        return snapshot
          ? [
              {
                id: sub.versionId,
                state: sub.state as "SUBMITTED" | "WITHDRAWN" | "SUPERSEDED",
                fields: weeklyFields(snapshot.content),
                at: sub.submittedAt,
                author: "",
                attachments: attachments(snapshot.content),
              },
            ]
          : [];
      }),
      feedbackHistory,
      ...(lastFeedback
        ? {
            feedback: {
              name: lastFeedback.createdByName || "Supervisor",
              date: feedbackHistory.at(-1)!.date,
              text: lastFeedback.body,
              status:
                lastFeedback.decision === "NEEDS_CHANGES"
                  ? ("Needs Changes" as const)
                  : ("Reviewed" as const),
            },
          }
        : {}),
      ...(doc.editableDraft
        ? {
            editableDraft: {
              fields: weeklyFields(doc.editableDraft.content),
              attachments: attachments(doc.editableDraft.content),
              savedAt: doc.editableDraft.savedAt,
            },
          }
        : {}),
    };
    weekly[period.weekStart] = record;
  }
  function content(report: WeeklyReport): WeeklyContent {
    return {
      ...report.fields,
      attachments: report.attachments.map((file) => ({ file_id: file.id })),
    };
  }
  return {
    ...api,
    weekly,
    saveReport: (report: WeeklyReport) =>
      api.save(report.week, content(report), {
        revision: report.serverRevision,
        editableRevision: report.editableServerRevision,
      }),
    submitReport: (report: WeeklyReport) =>
      api.submit(report.week, content(report), {
        revision: report.serverRevision,
        editableRevision: report.editableServerRevision,
      }),
  };
}
