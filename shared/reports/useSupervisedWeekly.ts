import { projectReadOnly } from "../project-work/semesters";
import { useCallback, useEffect, useRef, useState } from "react";
import { type SessionClient, ApiError } from "../auth/session-client";
import type { ProjectWorkspace } from "../contracts/project-work";
import type {
  WeeklyDocument,
  WeeklyPeriod,
  WeeklySubmission,
  WeeklyOpened,
  WeeklyAttachment,
} from "./useWeeklyReports";
export type SupervisedWeeklyEntry = {
  id: string;
  project: ProjectWorkspace;
  document: WeeklyDocument;
  submission: WeeklySubmission;
  period: WeeklyPeriod;
  opened?: WeeklyOpened;
  files: WeeklyAttachment[];
};
export function useSupervisedWeekly(client: SessionClient | null, accountId: string | undefined) {
  const [state, setState] = useState<{
      owner: string;
      projects: ProjectWorkspace[];
      periods: WeeklyPeriod[];
      entries: SupervisedWeeklyEntry[];
    }>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const sequence = useRef(0),
    lock = useRef(false),
    opened = useRef<Record<string, WeeklyOpened>>({}),
    files = useRef<Record<string, WeeklyAttachment[]>>({}),
    keys = useRef(new Map<string, string>());
  const current = state?.owner === accountId ? state : undefined;
  const reload = useCallback(async () => {
    if (!client || !accountId) return;
    const version = ++sequence.current;
    try {
      const projects = await client.authorizedRequest<ProjectWorkspace[]>("/projects/supervised"),
        entries: SupervisedWeeklyEntry[] = [],
        periods = new Map<string, WeeklyPeriod>();
      for (const project of projects) {
        const list = await client.authorizedRequest<{
          periods: WeeklyPeriod[];
          documents: WeeklyDocument[];
        }>(`/projects/${project.id}/weekly-reports`);
        for (const period of list.periods) periods.set(period.id, period);
        for (const document of list.documents)
          for (const submission of document.submissions.filter((s) => s.state !== "WITHDRAWN")) {
            const period = list.periods.find((p) => p.id === document.periodId);
            if (period)
              entries.push({
                id: submission.id,
                project,
                document,
                submission,
                period,
                ...(opened.current[submission.id] ? { opened: opened.current[submission.id] } : {}),
                files: files.current[submission.id] ?? [],
              });
          }
      }
      if (version === sequence.current) {
        setState({
          owner: accountId,
          projects,
          entries,
          periods: [...periods.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart)),
        });
        setError("");
      }
    } catch {
      if (version === sequence.current) setError("Could not load assigned weekly reports. Retry.");
    }
  }, [client, accountId]);
  useEffect(() => {
    opened.current = {};
    files.current = {};
    keys.current.clear();
    void reload();
    return () => {
      ++sequence.current;
    };
  }, [reload]);
  async function open(id: string) {
    const entry = current?.entries.find((e) => e.id === id);
    if (!entry || !client) return false;
    setBusy(true);
    try {
      const snapshot = await client.authorizedRequest<WeeklyOpened>(
        `/projects/${entry.project.id}/weekly-reports/${entry.document.id}/submissions/${id}`,
      );
      const attachments: WeeklyAttachment[] = [];
      for (const ref of snapshot.content.attachments ?? []) {
        const file = await client.authorizedRequest<{
          id: string;
          name: string;
          mime: string;
          base64: string;
        }>(`/projects/${entry.project.id}/report-files/${ref.file_id}`);
        attachments.push({
          id: file.id,
          name: file.name,
          mime: file.mime,
          url: `data:${file.mime};base64,${file.base64}`,
        });
      }
      opened.current[id] = snapshot;
      files.current[id] = attachments;
      await reload();
      return true;
    } catch {
      setError("Could not open this submission. Retry.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function review(id: string, body: string, decision: "REVIEWED" | "NEEDS_CHANGES") {
    const entry = current?.entries.find((e) => e.id === id);
    if (!entry || !client || lock.current || !body.trim()) return false;
    if (projectReadOnly(entry.project)) { setError("Previous or completed project: read only."); return false; }
    lock.current = true;
    setBusy(true);
    const identity = JSON.stringify({ id, body, decision });
    let key = keys.current.get(identity);
    if (!key) {
      key = crypto.randomUUID();
      keys.current.set(identity, key);
    }
    try {
      await client.authorizedRequest(
        `/projects/${entry.project.id}/weekly-reports/${entry.document.id}/submissions/${id}/feedback`,
        "POST",
        { requestKey: key, body, decision },
      );
      await open(id);
      return true;
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.status === 409
          ? "This submission changed or is no longer current. Reload before retrying."
          : "Could not save feedback. Your input is preserved.",
      );
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return {
    projects: current?.projects ?? [],
    periods: current?.periods ?? [],
    entries: current?.entries ?? [],
    loading: !!client && !current,
    error,
    busy,
    reload,
    open,
    review,
  };
}
