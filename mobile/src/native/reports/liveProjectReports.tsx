import type { DraftChoice } from "../../../../shared/reports/draft-merge";
import { ReportAssets } from "../../../../shared/reports/report-assets";
import {
  currentProjectTerm,
  projectReadOnly,
  semesterProjects,
} from "../../../../shared/project-work/semesters";
import { onReportImported } from "../../../../shared/reports/import-events";
import { projectMark } from "../../../../shared/reports/project-mark";
import {
  normalizeFinalDocument,
  normalizePresentation,
} from "../../../../shared/reports/report-content";
import { starterDeck, newSlide } from "@/domain/presentation/presentations";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useWorkspace } from "@/state/WorkspaceProvider";
import { useNativeSession } from "@/state/NativeSession";
import { authClient } from "@/features/auth/client";
import {
  ReportWorkspaceClient,
  reportFailure,
  type ReportKind,
  type ReportDraftConflict,
  type ReportWindow,
} from "../../../../shared/reports/useReportWorkspace";
import type { ProjectWorkspace } from "../../../../shared/contracts/project-work";
import type { Workspace, Report, Action, Project, User } from "@/domain/workspace";
import type { LiveReportsData } from "./liveWeekly";
type EditorContext = {
  draftConflict: (reportId: string) => ReportDraftConflict<any> | null;
  resolveDraftConflict: (
    reportId: string,
    choices: Record<string, DraftChoice>,
  ) => Promise<boolean>;
  history: (
    reportId: string,
    before?: number,
  ) => Promise<import("../../../../shared/reports/useReportWorkspace").ReportVersionPage>;
  restore: (reportId: string, versionId: string) => Promise<boolean>;
  actorId: string;
  state: Workspace;
  act: (action: Action) => Promise<boolean>;
};
const Context = createContext<EditorContext | null>(null);
export function useLiveReportHistory() {
  return useContext(Context);
}
export function useReportEditorWorkspace(reportId: string) {
  const local = useWorkspace(),
    context = useContext(Context),
    opened = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!context || opened.current === reportId) return;
    const actor = context.state.users.find((u) => u.id === context.actorId);
    if (
      actor?.role === "supervisor" &&
      !context.state.reports.find((r) => r.id === reportId)?.openedBy.includes(context.actorId)
    ) {
      opened.current = reportId;
      void context.act({ type: "report.view", id: reportId });
    }
  }, [context, reportId]);
  return context ?? local;
}

export function LiveProjectReports({
  kind,
  render,
  selectedProject,
  selectedSemester = "current",
}: {
  selectedProject?: string | null;
  selectedSemester?: string;
  kind: "final" | "presentation";
  render: (data: LiveReportsData) => ReactNode;
}) {
  const local = useWorkspace(),
    { account } = useNativeSession();
  const [importRevision, setImportRevision] = useState(0);
  useEffect(() => onReportImported(() => setImportRevision((n) => n + 1)), []);

  const [records, setRecords] = useState<{
    accountId: string;
    loadRevision: number;
    selectionKey: string;
    kind: string;
    projects: ProjectWorkspace[];
    stores: Map<string, ReportWorkspaceClient<any>>;
    opened: Map<string, any>;
  }>();
  const [error, setError] = useState("");
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const [, redraw] = useState(0);
  const epoch = useRef(0),
    busy = useRef(false),
    reviewKeys = useRef(new Map<string, string>());
  useEffect(() => {
    const generation = ++epoch.current;
    busy.current = false;
    // Reset the external request lifecycle on signed-in account or report-kind changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setError("");
    if (!account) return;
    void (async () => {
      try {
        const projects =
          account.role === "SUPERVISOR"
            ? await authClient.authorizedRequest<ProjectWorkspace[]>("/projects/supervised")
            : [await authClient.authorizedRequest<ProjectWorkspace>("/projects/mine")];
        const stores = new Map<string, ReportWorkspaceClient<any>>();
        await Promise.all(
          projects.map(async (project) => {
            const store = new ReportWorkspaceClient<any>(
              authClient,
              account.id,
              project.id,
              kind.toUpperCase() as ReportKind,
            );
            await store.load();
            stores.set(project.id, store);
          }),
        );
        const opened = new Map<string, any>();
        const eligible = semesterProjects(projects, selectedSemester);
        const target = eligible.find((p) => p.id === selectedProject) ?? eligible[0];
        const toOpen = account.role === "SUPERVISOR" ? (target ? [target] : []) : projects;
        await Promise.all(
          toOpen.map(async (project) => {
            const store = stores.get(project.id)!;
            const submission =
              store.document?.submissions.find((s) => s.state === "SUBMITTED") ??
              store.document?.submissions[0];
            if (!submission || submission.state === "WITHDRAWN") return;
            const snapshot = await authClient.authorizedRequest<any>(
              `/projects/${project.id}/report-workspaces/${kind.toUpperCase()}/submissions/${submission.id}`,
            );
            const assets = new ReportAssets(authClient, project.id, account.id);
            opened.set(project.id, { ...snapshot, content: await assets.decode(snapshot.content) });
          }),
        );
        if (epoch.current === generation)
          setRecords({
            accountId: account.id,
            loadRevision: importRevision,
            selectionKey: `${selectedSemester}:${selectedProject ?? ""}`,
            kind,
            projects,
            stores,
            opened,
          });
      } catch (cause) {
        if (epoch.current === generation) setError(reportFailure(cause));
      }
    })();
    return () => {
      epoch.current++;
    };
  }, [account?.id, account?.role, kind, importRevision, selectedProject, selectedSemester]);
  const current =
    records &&
    records.accountId === account?.id &&
    records.kind === kind &&
    (account?.role !== "SUPERVISOR" ||
      (records.loadRevision === importRevision &&
        records.selectionKey === `${selectedSemester}:${selectedProject ?? ""}`))
      ? records
      : undefined;
  const projects: Project[] = (current?.projects ?? []).map((p) => {
    const store = current!.stores.get(p.id)!;
    const open =
      !p.readOnly &&
      store.window.isOpen &&
      (!store.window.closesAt || Date.parse(store.window.closesAt) >= clock);
    return {
      id: p.id,
      readOnly: projectReadOnly(p),
      title: p.name,
      ...(!p.readOnly ? { projectMark: projectMark(p.name, p.abstract) } : {}),
      description: p.abstract,
      termId: p.term.id,
      termName: p.term.name,
      currentTerm: currentProjectTerm(p),

      studentIds: p.students.map((m) => m.id),
      supervisorIds: p.supervisors.map((m) => m.id),
      table: "",
      budget: 0,
      finalOpen: kind === "final" && open,
      presentationOpen: kind === "presentation" && open,
    };
  });
  const users: User[] = [
    ...new Map(
      (current?.projects ?? [])
        .flatMap((p) => [
          ...p.students.map((m) => ({
            id: m.id,
            name: m.name,
            role: "student" as const,
            email: "",
            bio: "",
            universityNumber: m.universityNumber ?? "",
          })),
          ...p.supervisors.map((m) => ({
            id: m.id,
            name: m.name,
            role: "supervisor" as const,
            email: "",
            bio: "",
          })),
        ])
        .map((u) => [u.id, u]),
    ).values(),
  ];
  const reports: Report[] = (current?.projects ?? []).flatMap((p) => {
    const store = current!.stores.get(p.id)!,
      doc = store.document;
    if (account?.role === "SUPERVISOR" && !doc) return [];
    const opened = current!.opened.get(p.id),
      rawContent = account?.role === "SUPERVISOR" ? opened?.content : doc?.content;
    const content = rawContent
      ? kind === "final"
        ? normalizeFinalDocument(rawContent, {
            meta: {
              title: p.name,
              supervisor: p.supervisors.map((s) => s.name).join(" / "),
              students: p.students.map((s) => ({ name: s.name, number: s.universityNumber ?? "" })),
              specialization: "Computer Engineering",
              department: "Computer Engineering",
              date: "",
            },
            sections: [],
          })
        : normalizePresentation(rawContent, starterDeck(p.name), newSlide)
      : undefined;
    const latest = doc?.submissions.find((s) => s.state === "SUBMITTED") ?? doc?.submissions[0];
    return [
      {
        id: p.id + ":" + kind,
        projectId: p.id,
        kind,
        week: 0,
        status:
          account?.role === "SUPERVISOR"
            ? latest?.state === "SUBMITTED"
              ? latest.reviewDecision === "NEEDS_CHANGES"
                ? "changes"
                : latest.reviewDecision === "REVIEWED"
                  ? "reviewed"
                  : "submitted"
              : "draft"
            : doc?.state === "SUBMITTED"
              ? "submitted"
              : "draft",
        fields: {},
        template: "margin",
        color: "#526443",
        savedAt: doc?.savedAt,
        ...(kind === "final" && content ? { document: content as Report["document"] } : {}),
        ...(kind === "presentation" && content ? { deck: content as Report["deck"] } : {}),
        openedBy: opened ? [account!.id] : [],
        feedback: (opened?.feedback ?? []).map((f: any) => ({
          id: f.id,
          authorId: f.createdBy,
          body: f.body,
          section: "",
          createdAt: f.createdAt,
          submissionId: latest?.id,
        })),
        history: (doc?.submissions ?? [])
          .slice()
          .reverse()
          .map((s) => ({
            id: s.id,
            state: s.state as "SUBMITTED" | "WITHDRAWN" | "SUPERSEDED",
            fields: {},
            template: "margin",
            color: "#526443",
            submittedAt: s.submittedAt,
          })),
      },
    ];
  });
  async function submittedContent(projectId: string, submissionId: string) {
    const opened = await authClient.authorizedRequest<any>(
      `/projects/${projectId}/report-workspaces/${kind.toUpperCase()}/submissions/${submissionId}`,
    );
    const assets = new ReportAssets(authClient, projectId, account?.id);
    return { ...opened, content: await assets.decode(opened.content) };
  }
  async function act(action: Action) {
    if (!current || busy.current) return false;
    const projectId = "id" in action ? String(action.id).split(":")[0] : "";
    const store = current.stores.get(projectId);
    if (!store) return false;
    const generation = epoch.current;
    busy.current = true;
    try {
      const path = `/projects/${projectId}/report-workspaces/${kind.toUpperCase()}`;
      if (action.type === "report.save")
        await store.save(kind === "final" ? action.document : action.deck, {
          ...(action.startNew
            ? { startNew: true }
            : !action.autosave
              ? {
                  draftName: (current.projects.find((p) => p.id === projectId)?.name || kind).slice(
                    0,
                    120,
                  ),
                }
              : {}),
        });
      else if (action.type === "report.submit") await store.submit();
      else if (action.type === "report.view") {
        const submission =
          store.document?.submissions.find((s) => s.state === "SUBMITTED") ??
          store.document?.submissions[0];
        if (submission) {
          const opened = await submittedContent(projectId, submission.id);
          if (epoch.current === generation) current.opened.set(projectId, opened);
        }
      } else if (action.type === "report.review") {
        const input = {
          body: action.body,
          decision: action.status === "changes" ? "NEEDS_CHANGES" : "REVIEWED",
        };
        const fingerprint = JSON.stringify([projectId, action.submissionId, input]);
        if (!reviewKeys.current.has(fingerprint))
          reviewKeys.current.set(fingerprint, globalThis.crypto.randomUUID());
        await authClient.authorizedRequest(
          path + "/submissions/" + action.submissionId + "/feedback",
          "POST",
          { ...input, requestKey: reviewKeys.current.get(fingerprint) },
        );
        const opened = await submittedContent(projectId, action.submissionId);
        if (epoch.current === generation) current.opened.set(projectId, opened);
      } else if (action.type === "report.reopen") {
        await authClient.authorizedRequest(path + "/reopen", "POST", {
          expectedRevision: store.document?.revision,
        });
        await store.load();
      } else return false;
      if (epoch.current !== generation) return false;
      setError("");
      redraw((v) => v + 1);
      return true;
    } catch (cause) {
      if (epoch.current === generation) setError(reportFailure(cause));
      return false;
    } finally {
      if (epoch.current === generation) busy.current = false;
    }
  }
  async function history(reportId: string, before?: number) {
    const store = current?.stores.get(reportId.split(":")[0]);
    if (!store) throw Error("Project reports are not loaded.");
    return store.history(before);
  }
  async function restore(reportId: string, versionId: string) {
    const store = current?.stores.get(reportId.split(":")[0]);
    if (!store || busy.current) return false;
    busy.current = true;
    const generation = epoch.current;
    try {
      await store.restore(versionId);
      if (epoch.current !== generation) return false;
      redraw((v) => v + 1);
      setError("");
      return true;
    } catch (cause) {
      if (epoch.current === generation) setError(reportFailure(cause));
      return false;
    } finally {
      if (epoch.current === generation) busy.current = false;
    }
  }
  async function setReportWindow(projectId: string, isOpen: boolean) {
    const store = current?.stores.get(projectId);
    const project = current?.projects.find((p) => p.id === projectId);
    if (
      !store ||
      !project ||
      projectReadOnly(project) ||
      account?.role !== "SUPERVISOR" ||
      busy.current
    )
      return false;
    const generation = epoch.current;
    busy.current = true;
    try {
      await authClient.authorizedRequest<{ revision: number }>(
        `/projects/${projectId}/report-workspaces/${kind.toUpperCase()}/window`,
        "PUT",
        { expectedRevision: store.window.revision, isOpen },
      );
      if (epoch.current !== generation) return false;
      store.window = await authClient.authorizedRequest<ReportWindow>(
        `/projects/${projectId}/report-workspaces/${kind.toUpperCase()}/window`,
      );
      if (epoch.current !== generation) return false;
      setError("");
      redraw((value) => value + 1);
      return true;
    } catch {
      if (epoch.current === generation) {
        try {
          store.window = await authClient.authorizedRequest<ReportWindow>(
            `/projects/${projectId}/report-workspaces/${kind.toUpperCase()}/window`,
          );
          if (epoch.current === generation) redraw((value) => value + 1);
        } catch {
          /* Retain the last confirmed state and offer another attempt. */
        }
        setError(
          "Could not change submissions. The latest available state is shown; retry. / تعذر تغيير حالة التسليم؛ أعيدي المحاولة.",
        );
      }
      return false;
    } finally {
      if (epoch.current === generation) busy.current = false;
    }
  }
  async function resolveDraftConflict(reportId: string, choices: Record<string, DraftChoice>) {
    const store = current?.stores.get(reportId.split(":")[0]);
    if (!store || busy.current) return false;
    const generation = epoch.current;
    busy.current = true;
    try {
      await store.resolveConflict(choices);
      if (epoch.current !== generation) return false;
      setError("");
      redraw((value) => value + 1);
      return true;
    } catch (cause) {
      if (epoch.current === generation) {
        setError(reportFailure(cause));
        redraw((value) => value + 1);
      }
      return false;
    } finally {
      if (epoch.current === generation) busy.current = false;
    }
  }
  const state = { ...local.state, projects, users, reports, tasks: [] };
  return (
    <Context.Provider
      value={{
        actorId: account?.id ?? "",
        state,
        act,
        history,
        restore,
        resolveDraftConflict,
        draftConflict: (id) => current?.stores.get(id.split(":")[0])?.conflict ?? null,
      }}
    >
      {/* act reads request locks only when the child invokes an event, never during this render. */}
      {/* eslint-disable-next-line react-hooks/refs */}
      {render({
        state,
        actorId: account?.id ?? "",
        error,
        act,
        setReportWindow,
        loading: !current && !error,
        refreshReports: () => setImportRevision((n) => n + 1),
      })}
    </Context.Provider>
  );
}
