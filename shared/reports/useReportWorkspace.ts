import { ReportAssets } from "./report-assets";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, type SessionClient } from "../auth/session-client";
export type ReportKind = "FINAL" | "PRESENTATION";
export type ReportWorkspace<T> = {
  id: string;
  kind: ReportKind;
  revision: number;
  state: string;
  savedAt: string;
  content: T | null;
  submissions: {
    id: string;
    state: string;
    submittedAt: string;
    versionId: string;
    versionNumber?: number;
    reviewDecision?: string | null;
    reviewedAt?: string | null;
  }[];
};
export type ReportWindow = { revision: number; isOpen: boolean; closesAt: string | null };
export type ReportVersionPage = {
  items: { id: string; number: number; revision: number; savedAt: string }[];
  nextBefore: number | null;
};
export function reportFailure(error: unknown): string {
  return error instanceof ApiError && error.status === 409
    ? "The report changed or is locked. Reload before saving; your edits have not been overwritten."
    : "Could not save or load the project report. Check the connection and retry.";
}
export class ReportWorkspaceClient<T> {
  document: ReportWorkspace<T> | null = null;
  window: ReportWindow = { revision: -1, isOpen: false, closesAt: null };
  loaded = false;
  opened: {
    content: T;
    feedback: {
      id: string;
      body: string;
      decision: string | null;
      createdBy: string;
      createdAt: string;
    }[];
  } | null = null;
  private busy = false;
  private submissionKey: { revision: number; key: string } | undefined;
  private assets: ReportAssets;
  private client: SessionClient;
  private accountId: string;
  private projectId: string;
  private kind: ReportKind;
  constructor(client: SessionClient, accountId: string, projectId: string, kind: ReportKind) {
    this.assets = new ReportAssets(client, projectId, accountId);
    this.client = client;
    this.accountId = accountId;
    this.projectId = projectId;
    this.kind = kind;
  }
  private path(suffix = "") {
    return `/projects/${encodeURIComponent(this.projectId)}/report-workspaces/${this.kind}${suffix}`;
  }
  private account() {
    if (this.client.account?.id !== this.accountId) throw Error("The signed-in account changed.");
  }
  async load() {
    this.account();
    const [document, window] = await Promise.all([
      this.client.authorizedRequest<ReportWorkspace<T> | null>(this.path()),
      this.client.authorizedRequest<ReportWindow>(this.path("/window")),
    ]);
    const actual = document?.id
      ? { ...document, content: await this.assets.decode(document.content) }
      : null;
    const latest =
      actual?.submissions.find((s) => s.state === "SUBMITTED") ?? actual?.submissions[0];
    const opened =
      this.client.account?.role === "STUDENT" && latest
        ? await this.client.authorizedRequest<NonNullable<typeof this.opened>>(
            this.path("/submissions/" + latest.id),
          )
        : null;
    this.account();
    this.document = actual;
    this.window = window;
    this.opened = opened ? { ...opened, content: await this.assets.decode(opened.content) } : null;
    this.loaded = true;
  }
  async save(content: T, options?: { detachImportedSource?: boolean; draftName?: string; startNew?: boolean }) {
    this.account();
    if (!this.loaded || this.busy) throw Error("Load the report before saving.");
    this.busy = true;
    try {
      const encoded = await this.assets.encode(content);
      const saved = await this.client.authorizedRequest<ReportWorkspace<T>>(this.path(), "PUT", {
        expectedRevision: this.document?.revision ?? -1,
        content: encoded.content,
        ...(options?.draftName ? { draftName: options.draftName } : {}),
        ...(options?.startNew ? { startNew: true } : {}),
        ...(options?.detachImportedSource ? { detachImportedSource: true } : {}),
        ...(encoded.assetIds.length ? { assetIds: encoded.assetIds } : {}),
      });
      this.account();
      this.document = {
        ...saved,
        content,
        kind: this.kind,
        submissions: this.document?.submissions ?? [],
      };
      return this.document;
    } finally {
      this.busy = false;
    }
  }
  async history(before?: number): Promise<ReportVersionPage> {
    this.account();
    const result = await this.client.authorizedRequest<ReportVersionPage>(
      this.path("/versions" + (before ? "?before=" + before : "")),
    );
    this.account();
    return result;
  }
  async restore(versionId: string) {
    this.account();
    if (!this.loaded || !this.document || this.busy)
      throw Error("Load the draft before restoring.");
    this.busy = true;
    try {
      await this.client.authorizedRequest(this.path("/restore"), "POST", {
        expectedRevision: this.document.revision,
        versionId,
      });
      this.account();
      await this.load();
      return this.document;
    } finally {
      this.busy = false;
    }
  }
  get submissionPending() {
    return !!this.submissionKey;
  }
  async submit() {
    this.account();
    if (!this.loaded || !this.document || this.busy)
      throw Error("Load and save the report before submission.");
    this.busy = true;
    const revision = this.document.revision;
    if (this.submissionKey?.revision !== revision)
      this.submissionKey = { revision, key: globalThis.crypto.randomUUID() };
    try {
      const result = await this.client.authorizedRequest<{ id: string }>(
        this.path("/submissions"),
        "POST",
        { expectedRevision: revision, requestKey: this.submissionKey.key, note: "" },
      );
      this.account();
      await this.load();
      this.submissionKey = undefined;
      return result;
    } finally {
      this.busy = false;
    }
  }
}
export function useReportWorkspace<T>(
  client: SessionClient | null,
  accountId: string | undefined,
  projectId: string | undefined,
  kind: ReportKind,
) {
  const store = useMemo(
    () =>
      client && accountId && projectId
        ? new ReportWorkspaceClient<T>(client, accountId, projectId, kind)
        : null,
    [client, accountId, projectId, kind],
  );
  const [state, setState] = useState<{
    store: typeof store;
    document: ReportWorkspace<T> | null;
    window: ReportWindow;
    error: string;
    loaded: boolean;
  }>();
  const [saving, setSaving] = useState(false);
  const epoch = useRef(0);
  const reload = useCallback(async () => {
    if (!store) return;
    const version = ++epoch.current;
    try {
      await store.load();
      if (epoch.current === version)
        setState({
          store,
          document: store.document,
          window: store.window,
          error: "",
          loaded: true,
        });
    } catch (error) {
      if (epoch.current === version)
        setState((previous) =>
          previous?.store === store
            ? { ...previous, error: reportFailure(error), loaded: false }
            : {
                store,
                document: null,
                window: store.window,
                error: reportFailure(error),
                loaded: false,
              },
        );
    }
  }, [store]);
  useEffect(() => {
    void reload();
    return () => {
      epoch.current++;
    };
  }, [reload]);
  useEffect(() => {
    if (typeof window === "undefined" || !window.addEventListener) return;
    const imported = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail?.projectId === projectId && detail?.kind === kind) void reload();
    };
    window.addEventListener("labassist-report-imported", imported);
    return () => window.removeEventListener("labassist-report-imported", imported);
  }, [reload, projectId, kind]);
  const current = state?.store === store ? state : undefined;
  async function save(content: T, options?: { draftName?: string; startNew?: boolean }) {
    if (!store || !current?.loaded) return false;
    const version = epoch.current;
    setSaving(true);
    try {
      await store.save(content, options);
      if (epoch.current === version)
        setState({
          store,
          document: store.document,
          window: store.window,
          error: "",
          loaded: true,
        });
      return epoch.current === version;
    } catch (error) {
      if (epoch.current === version) setState({ ...current, error: reportFailure(error) });
      return false;
    } finally {
      if (epoch.current === version) setSaving(false);
    }
  }
  async function submit() {
    if (!store || !current?.loaded) return false;
    const version = epoch.current;
    setSaving(true);
    try {
      await store.submit();
      if (epoch.current === version)
        setState({
          store,
          document: store.document,
          window: store.window,
          error: "",
          loaded: true,
        });
      return epoch.current === version;
    } catch (error) {
      if (epoch.current === version) setState({ ...current, error: reportFailure(error) });
      return false;
    } finally {
      if (epoch.current === version) setSaving(false);
    }
  }
  async function restore(versionId: string) {
    if (!store || !current?.loaded) return false;
    const version = epoch.current;
    setSaving(true);
    try {
      await store.restore(versionId);
      if (epoch.current === version)
        setState({
          store,
          document: store.document,
          window: store.window,
          error: "",
          loaded: true,
        });
      return epoch.current === version;
    } catch (error) {
      if (epoch.current === version) setState({ ...current, error: reportFailure(error) });
      return false;
    } finally {
      if (epoch.current === version) setSaving(false);
    }
  }
  return {
    document: current?.document ?? null,
    feedback: current ? (store?.opened?.feedback ?? []) : [],
    window: current?.window,
    loaded: !!current?.loaded,
    loading: !!store && !current,
    error: current?.error ?? "",
    saving,
    submit,
    history: async (before?: number) => {
      if (!store) throw Error("Load the project first.");
      return store.history(before);
    },
    restore,
    submissionPending: !!store?.submissionPending,
    save,
    reload,
  };
}
