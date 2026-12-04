import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, type SessionClient } from "../auth/session-client";
export type WeeklyContent = {
  work: string;
  progress: number;
  progressNote: string;
  tasks: string;
  hasDelays: boolean;
  delayReason: string;
  delayAction: string;
  problems: string;
  plan: string;
  attachments?: { file_id: string }[];
};
export type WeeklyPeriod = {
  id: string;
  weekNumber: number;
  weekStart: string;
  opensAt: string;
  dueAt: string;
  lateUntil: string;
};
export type WeeklySubmission = {
  id: string;
  versionId: string;
  state: string;
  submittedAt: string;
  isLate: boolean;
  firstViewedAt: string | null;
  firstViewedBy?: string | null;
  submittedBy?: string;
  summary?: string;
  progress?: number;
  reviewDecision?: string | null;
};
export type WeeklyDocument = {
  id: string;
  periodId: string;
  state: string;
  revision: number;
  savedAt?: string;
  draft: WeeklyContent | null;
  editableDraft?: { content: WeeklyContent; revision: number; savedAt: string } | null;
  submissions: WeeklySubmission[];
};
export type WeeklyOpened = WeeklySubmission & {
  content: WeeklyContent;
  feedback: { id: string; body: string; decision: string; createdBy: string; createdByName?: string; createdAt: string }[];
};
export type WeeklyVersionHint = {
  revision?: number | undefined;
  editableRevision?: number | undefined;
};
export type WeeklyAttachment = { id: string; name: string; mime: string; url: string };
export function useWeeklyReports(
  client: SessionClient | null,
  projectId: string | undefined,
  accountId: string | undefined,
) {
  const [data, setData] = useState<{
      accountId: string;
      projectId: string;
      periods: WeeklyPeriod[];
      documents: WeeklyDocument[];
      opened: Record<string, WeeklyOpened>;
      files: Record<string, WeeklyAttachment>;
    }>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const version = useRef(0),
    lock = useRef(false),
    submitKey = useRef<
      { identity: string; path: string; body: Record<string, unknown> } | undefined
    >(undefined),
    fileKeys = useRef(new Map<string, string>());
  const dataRef = useRef(data);
  dataRef.current = data;
  const fileCache = useRef<Record<string, WeeklyAttachment>>({});
  const current =
    data && data.projectId === projectId && data.accountId === accountId ? data : undefined;
  const base = projectId ? `/projects/${projectId}/weekly-reports` : "";
  const reload = useCallback(async () => {
    if (!client || !projectId || !accountId) return;
    const seq = ++version.current;
    try {
      const list = await client.authorizedRequest<{
        periods: WeeklyPeriod[];
        documents: WeeklyDocument[];
      }>(`/projects/${projectId}/weekly-reports`);
      const opened: Record<string, WeeklyOpened> = {},
        files: Record<string, WeeklyAttachment> = { ...fileCache.current };
      // Student reads do not mark a submission as viewed by a supervisor.
      if (client.account?.role === "STUDENT")
        for (const doc of list.documents) {
          for (const sub of doc.submissions.filter((s) => s.state !== "WITHDRAWN"))
            opened[sub.id] = await client.authorizedRequest(
              `/projects/${projectId}/weekly-reports/${doc.id}/submissions/${sub.id}`,
            );
          const references = [
            ...(doc.draft?.attachments ?? []),
            ...(doc.editableDraft?.content.attachments ?? []),
            ...doc.submissions.flatMap((sub) => opened[sub.id]?.content.attachments ?? []),
          ];
          for (const ref of references) {
            if (files[ref.file_id]) continue;
            const file = await client.authorizedRequest<{
              id: string;
              name: string;
              mime: string;
              base64: string;
            }>(`/projects/${projectId}/report-files/${ref.file_id}`);
            files[file.id] = {
              id: file.id,
              name: file.name,
              mime: file.mime,
              url: `data:${file.mime};base64,${file.base64}`,
            };
          }
        }
      if (seq === version.current) {
        fileCache.current = files;
        const next = { accountId, projectId, ...list, opened, files };
        dataRef.current = next;
        setData(next);
        setError("");
      }
    } catch (cause) {
      if (seq === version.current)
        setError(
          cause instanceof ApiError && cause.status === 409
            ? "Report changed. Reload before retrying."
            : "Could not load reports. Retry.",
        );
    }
  }, [client, projectId, accountId]);
  useEffect(() => {
    fileCache.current = {};
    void reload();
    fileKeys.current.clear();
    submitKey.current = undefined;
    return () => {
      ++version.current;
    };
  }, [reload]);
  async function work<T>(action: () => Promise<T>) {
    if (!client || !projectId || !accountId || lock.current) return null;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await action();
      await reload();
      return result;
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.status === 409
          ? "Report changed or is locked. Reload before retrying; your input is preserved."
          : "Could not save this report. Your input is preserved.",
      );
      return null;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function documentFor(week: string) {
    const period = current?.periods.find((p) => p.weekStart === week);
    return current?.documents.find((d) => d.periodId === period?.id);
  }
  async function saveRaw(week: string, content: WeeklyContent, hint?: WeeklyVersionHint) {
    if (!client) throw Error("Session required");
    const period = current?.periods.find((p) => p.weekStart === week);
    if (!period) throw Error("No reporting period is configured for this week.");
    let doc = documentFor(week);
    if (!doc) {
      doc = await client.authorizedRequest<WeeklyDocument>(base, "POST", {
        periodId: period.id,
        content,
      });
      const canonical = (value: unknown): unknown =>
        Array.isArray(value)
          ? value.map(canonical)
          : value && typeof value === "object"
            ? Object.fromEntries(
                Object.entries(value)
                  .sort(([a], [b]) => a.localeCompare(b))
                  .map(([k, v]) => [k, canonical(v)]),
              )
            : value;
      if (JSON.stringify(canonical(doc.draft)) !== JSON.stringify(canonical(content)))
        throw new ApiError(409);
    }
    return client.authorizedRequest<WeeklyDocument>(`${base}/${doc.id}`, "PATCH", {
      expectedRevision: hint?.revision ?? doc.revision,
      editableDraft: doc.state === "SUBMITTED",
      expectedEditableRevision: hint?.editableRevision ?? doc.editableDraft?.revision ?? 0,
      content,
    });
  }
  async function save(week: string, content: WeeklyContent, hint?: WeeklyVersionHint) {
    return !!(await work(() => saveRaw(week, content, hint)));
  }
  async function submit(week: string, content: WeeklyContent, hint?: WeeklyVersionHint) {
    return !!(await work(async () => {
      const identity = JSON.stringify({ week, content });
      if (submitKey.current?.identity === identity) {
        const result = await client!.authorizedRequest(
          submitKey.current.path,
          "POST",
          submitKey.current.body,
        );
        submitKey.current = undefined;
        return result;
      }
      const doc = await saveRaw(week, content, hint);
      const body = {
        expectedRevision: doc.revision,
        note: "",
        useEditableDraft: doc.state === "SUBMITTED",
        expectedEditableRevision: doc.editableDraft?.revision ?? 0,
        requestKey: crypto.randomUUID(),
      };
      const path = `${base}/${doc.id}/submissions`;
      submitKey.current = { identity, path, body };
      const result = await client!.authorizedRequest(path, "POST", body);
      submitKey.current = undefined;
      return result;
    }));
  }
  async function withdraw(week: string) {
    return !!(await work(async () => {
      const doc = documentFor(week),
        sub = doc?.submissions.find((s) => s.state === "SUBMITTED");
      if (!doc || !sub) throw Error("Submission not found");
      return client!.authorizedRequest(`${base}/${doc.id}/submissions/${sub.id}/revise`, "POST", {
        expectedRevision: doc.revision,
        withdraw: true,
      });
    }));
  }
  async function upload(name: string, url: string) {
    if (!client || !projectId) throw Error("Project session required");
    const key = name + "|" + url;
    let id = fileKeys.current.get(key);
    if (!id) {
      id = crypto.randomUUID();
      fileKeys.current.set(key, id);
    }
    const result = await client.authorizedRequest<{ id: string; name: string; mime: string }>(
      `/projects/${projectId}/report-files`,
      "POST",
      { id, name, base64: url.slice(url.indexOf(",") + 1) },
    );
    const file = { ...result, url };
    fileCache.current[file.id] = file;
    return file;
  }
  function versionFor(week: string) {
    const period = dataRef.current?.periods.find((p) => p.weekStart === week),
      doc = dataRef.current?.documents.find((d) => d.periodId === period?.id);
    return { revision: doc?.revision, editableRevision: doc?.editableDraft?.revision ?? 0 };
  }
  return {
    versionFor,
    periods: current?.periods ?? [],
    documents: current?.documents ?? [],
    opened: current?.opened ?? {},
    files: current?.files ?? {},
    loading: !!client && (!projectId || !current),
    error,
    busy,
    reload,
    save,
    submit,
    withdraw,
    upload,
  };
}
