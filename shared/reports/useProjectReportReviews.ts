import { ReportAssets } from "./report-assets";
import { semesterProjects } from "../project-work/semesters";
import { useCallback, useEffect, useRef, useState, type SetStateAction } from "react";
import type { SessionClient } from "../auth/session-client";
import { reportFailure, type ReportWorkspace, type ReportWindow } from "./useReportWorkspace";
import type { ProjectWorkspace } from "../contracts/project-work";
export type ReviewCriterion =
  | "problem"
  | "objectives"
  | "requirements"
  | "constraints"
  | "architecture"
  | "implementation"
  | "verification"
  | "results"
  | "discussion"
  | "conclusions"
  | "references";
export type ReportReviewView = {
  id: string;
  submissions: {
    version: string;
    fileName: string;
    submittedAt: string | null;
    fileSizeMb: number | null;
    pageCount: number | null;
    status: "draft" | "submitted" | "revision" | "approved";
    reviewedAt: string | null;
  }[];
  missing: ReviewCriterion[];
  criteria: Partial<Record<ReviewCriterion, boolean>>;
  feedback: {
    id: string;
    supervisorId?: string;
    text: string;
    date: string;
    version: string;
    kind: "comment" | "revision" | "approval";
  }[];
};
export type ReviewRow = {
  project: ProjectWorkspace;
  final: ReportWorkspace<any> | null;
  presentation: ReportWorkspace<any> | null;
  windows: Record<"FINAL" | "PRESENTATION", ReportWindow>;
  opened?: any;
  deck?: any;
  presentationOpened?: any;
};
const newest = (doc: ReportWorkspace<any> | null) =>
  doc?.submissions.find((s) => s.state === "SUBMITTED") ?? doc?.submissions[0];
export function useProjectReportReviews<T, R extends ReportReviewView = ReportReviewView>(
  client: SessionClient,
  accountId: string | undefined,
  selected: string | null,
  mapProject: (row: ReviewRow) => T,
  mapReview: (row: ReviewRow) => R,
  term = "current",
) {
  const [state, setState] = useState<{ accountId: string; rows: ReviewRow[] }>(),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false);
  const epoch = useRef(0),
    busy = useRef(false),
    keys = useRef(new Map<string, string>());
  const rows = state && state.accountId === accountId ? state.rows : [];
  const reload = useCallback(async () => {
    if (!accountId) return;
    const generation = ++epoch.current;
    try {
      const projects = await client.authorizedRequest<ProjectWorkspace[]>("/projects/supervised");
      const rows = await Promise.all(
        projects.map(async (project) => {
          const base = `/projects/${project.id}/report-workspaces/`;
          const [final, presentation, fw, pw] = await Promise.all([
            client.authorizedRequest<any>(base + "FINAL"),
            client.authorizedRequest<any>(base + "PRESENTATION"),
            client.authorizedRequest<ReportWindow>(base + "FINAL/window"),
            client.authorizedRequest<ReportWindow>(base + "PRESENTATION/window"),
          ]);
          return {
            project,
            final: final?.id ? final : null,
            presentation: presentation?.id ? presentation : null,
            windows: { FINAL: fw, PRESENTATION: pw },
          } as ReviewRow;
        }),
      );
      const eligible = semesterProjects(
        rows.map((r) => r.project),
        term,
      );
      const target =
        rows.find((r) => r.project.id === selected) ??
        rows.find((r) => eligible.some((p) => p.id === r.project.id));
      if (target) {
        const assets = new ReportAssets(client, target.project.id, accountId);
        const submission = newest(target.final),
          presentation = newest(target.presentation),
          base = `/projects/${target.project.id}/report-workspaces/`;
        if (submission)
          target.opened = await client.authorizedRequest(
            base + "FINAL/submissions/" + submission.id,
          );
        if (target.opened)
          target.opened = { ...target.opened, content: await assets.decode(target.opened.content) };
        if (presentation) {
          target.presentationOpened = await client.authorizedRequest<any>(
            base + "PRESENTATION/submissions/" + presentation.id,
          );
          target.deck = await assets.decode(target.presentationOpened.content);
        }
      }
      if (epoch.current === generation) {
        setState({ accountId, rows });
        setError("");
      }
    } catch (cause) {
      if (epoch.current === generation) setError(reportFailure(cause));
    }
  }, [client, accountId, selected, term]);
  useEffect(() => {
    void reload();
    return () => {
      epoch.current++;
    };
  }, [reload]);
  const reviews = rows.map(mapReview);
  async function change(action: () => Promise<unknown>) {
    if (busy.current) return false;
    busy.current = true;
    setSaving(true);
    const generation = epoch.current;
    try {
      await action();
      if (epoch.current !== generation) return false;
      await reload();
      return true;
    } catch (cause) {
      if (epoch.current === generation) setError(reportFailure(cause));
      return false;
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }
  async function setReviews(action: SetStateAction<R[]>) {
    const next = typeof action === "function" ? action(reviews) : action;
    const changed = next.find(
      (r) => JSON.stringify(r) !== JSON.stringify(reviews.find((v) => v.id === r.id)),
    );
    if (!changed) return true;
    const row = rows.find((r) => r.project.id === changed.id),
      prior = reviews.find((r) => r.id === changed.id),
      submission = row && newest(row.final);
    if (!row || !prior || !submission || row.project.readOnly) {
      setError("Only the current submitted project can be reviewed.");
      return false;
    }
    return change(async () => {
      const base = `/projects/${row.project.id}/report-workspaces/FINAL/submissions/${submission.id}`;
      if (JSON.stringify(changed.criteria) !== JSON.stringify(prior.criteria)) {
        const payload = {
            criteria: changed.criteria,
            expectedRunId: row.opened?.checklist?.runId ?? null,
          },
          fingerprint = JSON.stringify([base, "checklist", payload]);
        if (!keys.current.has(fingerprint)) keys.current.set(fingerprint, crypto.randomUUID());
        await client.authorizedRequest(base + "/checklist", "PUT", {
          ...payload,
          requestKey: keys.current.get(fingerprint),
        });
        keys.current.delete(fingerprint);
      }
      const note = changed.feedback.find((f) => !prior.feedback.some((old) => old.id === f.id));
      const decision = changed.submissions.at(-1)?.status;
      if (note || decision !== prior.submissions.at(-1)?.status) {
        const kind = note?.kind ?? (decision === "approved" ? "approval" : "revision"),
          body =
            note?.text ??
            (kind === "approval" ? "Approved." : "Please revise the submitted report.");
        const payload =
          kind === "comment"
            ? { body }
            : { body, decision: kind === "approval" ? "APPROVED" : "NEEDS_CHANGES" };
        const fingerprint = JSON.stringify([base, kind, payload]);
        if (!keys.current.has(fingerprint)) keys.current.set(fingerprint, crypto.randomUUID());
        await client.authorizedRequest(
          base + (kind === "comment" ? "/comments" : "/feedback"),
          "POST",
          { ...payload, requestKey: keys.current.get(fingerprint) },
        );
        keys.current.delete(fingerprint);
      }
    });
  }
  async function window(projectId: string, kind: "FINAL" | "PRESENTATION", isOpen: boolean) {
    const row = rows.find((r) => r.project.id === projectId);
    if (!row || row.project.readOnly) return false;
    return change(() =>
      client.authorizedRequest(`/projects/${projectId}/report-workspaces/${kind}/window`, "PUT", {
        expectedRevision: row.windows[kind].revision,
        isOpen,
      }),
    );
  }
  async function reopen(projectId: string, kind: "FINAL" | "PRESENTATION") {
    const row = rows.find((r) => r.project.id === projectId),
      document = kind === "FINAL" ? row?.final : row?.presentation;
    if (!row || !document || row.project.readOnly) return false;
    return change(() =>
      client.authorizedRequest(`/projects/${projectId}/report-workspaces/${kind}/reopen`, "POST", {
        expectedRevision: document.revision,
      }),
    );
  }
  async function commentPresentation(projectId: string, body: string) {
    const row = rows.find((r) => r.project.id === projectId),
      submission = row && newest(row.presentation);
    if (!row || !submission || row.project.readOnly || !body.trim()) return false;
    const path = `/projects/${projectId}/report-workspaces/PRESENTATION/submissions/${submission.id}/comments`,
      fingerprint = JSON.stringify([path, body]);
    if (!keys.current.has(fingerprint)) keys.current.set(fingerprint, crypto.randomUUID());
    return change(async () => {
      await client.authorizedRequest(path, "POST", {
        requestKey: keys.current.get(fingerprint),
        body,
      });
      keys.current.delete(fingerprint);
    });
  }
  return {
    rows,
    commentPresentation,
    projectOptions: rows.map(mapProject),
    reviews,
    setReviews,
    error,
    saving,
    loading: !state && !error,
    reload,
    window,
    reopen,
  };
}
