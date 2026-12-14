import { useCallback, useEffect, useRef, useState } from "react";
import type { SessionClient } from "../auth/session-client";
import { decodeAnalysisSnapshot, encodeAnalysisSnapshot } from "./analysisSnapshot";

export type AnalysisSnapshot<R, D, E> = { result: R; data: D; estimates: E };
export type SavedAnalysis<S> = { id: string; title: string; description: string; createdAt: string; snapshot: S };

/** Shared persistence for project analyses and private per-student drafts. */
export function useAnalysisPersistence<R, D, E>(client: SessionClient, projectId: string | undefined, snapshot: AnalysisSnapshot<R, D, E> | null) {
  type Snapshot = AnalysisSnapshot<R, D, E>;
  const [description, setDescriptionState] = useState("");
  const [draftSaved, setDraftSaved] = useState(false);
  const [analyses, setAnalyses] = useState<SavedAnalysis<Snapshot>[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [activeDescription, setActiveDescription] = useState("");
  const [restored, setRestored] = useState(false);
  const [persistenceError, setPersistenceError] = useState("");
  const failedCreate = useRef<{original: string; initial: Snapshot} | null>(null);
  const draftVersion = useRef(0);
  const draftQueue = useRef<Promise<unknown>>(Promise.resolve());
  const snapshotQueue = useRef<Promise<unknown>>(Promise.resolve());
  const storedSnapshots = useRef<Record<string, unknown>>({});
  const normalizedSnapshots = useRef(new WeakSet<object>());
  const openedSnapshot = useRef("");
  const openedResult = useRef("");
  const currentScope = useRef("");
  currentScope.current = `${projectId ?? ""}:${activeId ?? ""}`;
  const decodeRow = (row: SavedAnalysis<Snapshot>): SavedAnalysis<Snapshot> => {
    storedSnapshots.current[row.id] = row.snapshot;
    const decoded = decodeAnalysisSnapshot<R, D, E>(row.snapshot);
    normalizedSnapshots.current.add(decoded);
    return { ...row, snapshot: decoded };
  };
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingDraft = useRef<{projectId:string; value:string; version:number} | null>(null);
  const flushDraft = useCallback(() => {
    const pending = pendingDraft.current;
    if (!pending) return;
    pendingDraft.current = null;
    draftQueue.current = draftQueue.current.catch(() => {}).then(() => client.authorizedRequest(`/projects/${pending.projectId}/analysis-draft`, "PUT", { description: pending.value })).then(() => { if (draftVersion.current === pending.version) { setDraftSaved(true); setPersistenceError(""); } }).catch(() => { setDraftSaved(false); setPersistenceError("Could not save the draft. Please try editing it again."); });
  }, [client]);
  const setDescription = useCallback((value: string) => {
    setDescriptionState(value); setDraftSaved(false);
    const version = ++draftVersion.current;
    if (!projectId) return;
    pendingDraft.current = { projectId, value, version };
    if (draftTimer.current) clearTimeout(draftTimer.current);
    draftTimer.current = setTimeout(flushDraft, 500);
  }, [projectId, flushDraft]);
  useEffect(() => {
    let live = true;
    const version = draftVersion.current;
    setActiveId(null); setRestored(false); setAnalyses([]); setDescriptionState(""); setDraftSaved(false);
    if (projectId) {
      void Promise.all([client.authorizedRequest<{description:string; exists?:boolean}>(`/projects/${projectId}/analysis-draft`), client.authorizedRequest<SavedAnalysis<Snapshot>[]>(`/projects/${projectId}/analyses`)]).then(([draft, rows]) => { if (live) { setAnalyses(rows.slice(0,1).map(decodeRow)); if (version === draftVersion.current) { setDescriptionState(draft.exists === true || draft.description ? draft.description : rows[0]?.description || ""); setDraftSaved(!!draft.description); } } }).catch(() => live && setPersistenceError("Could not load the saved draft or analysis."));
    }
    return () => { live = false; if (draftTimer.current) clearTimeout(draftTimer.current); flushDraft(); };
  }, [client, projectId, flushDraft]);
  const saveNew = useCallback(async (original: string, initial: Snapshot) => {
    setActiveId(null); setRestored(false);
    failedCreate.current = { original, initial };
    if (!projectId) { setPersistenceError("A project is required to save the analysis."); return; }
    try {
      const row = await client.authorizedRequest<SavedAnalysis<Snapshot>>(`/projects/${projectId}/analyses`, "POST", { description: original, snapshot: initial });
      failedCreate.current = null;
      const decoded = decodeRow(row); openedSnapshot.current = JSON.stringify(decoded.snapshot); openedResult.current = JSON.stringify(decoded.snapshot.result); setAnalyses([decoded]); setActiveId(row.id); setActiveDescription(row.description); setPersistenceError("");
    } catch { setPersistenceError("Could not save this analysis. Check your connection."); }
  }, [client, projectId]);
  const retrySave = useCallback(() => {
    const failed = failedCreate.current;
    if (failed) void saveNew(failed.original, snapshot ?? failed.initial);
  }, [saveNew, snapshot]);
  const adopt = useCallback((row: SavedAnalysis<Snapshot>, restored = true) => { const decoded = normalizedSnapshots.current.has(row.snapshot) ? row : decodeRow(row); openedSnapshot.current = JSON.stringify(decoded.snapshot); openedResult.current = JSON.stringify(decoded.snapshot.result); setRestored(restored); setActiveId(row.id); setActiveDescription(row.description); setAnalyses([decoded]); return decoded.snapshot; }, []);
  const open = useCallback((row: SavedAnalysis<Snapshot>, updateDraft = true) => { if (updateDraft) setDescription(row.description); return adopt(row); }, [setDescription, adopt]);
  const snapshotJson = snapshot ? JSON.stringify(snapshot) : "";
  useEffect(() => {
    if (!projectId || !activeId || !snapshotJson || snapshotJson === openedSnapshot.current || (restored && JSON.stringify(snapshot?.result) === openedResult.current)) return;
    let sent = false;
    const flush = () => {
      if (sent) return;
      sent = true;
      const next = JSON.parse(snapshotJson) as Snapshot;
      snapshotQueue.current = snapshotQueue.current.catch(() => {}).then(async () => { const encoded = encodeAnalysisSnapshot(storedSnapshots.current[activeId], next); await client.authorizedRequest(`/projects/${projectId}/analyses/${activeId}`, "PATCH", { snapshot: encoded, description: activeDescription }); storedSnapshots.current[activeId] = encoded; normalizedSnapshots.current.add(next); if (currentScope.current === `${projectId}:${activeId}`) { openedSnapshot.current = JSON.stringify(next); openedResult.current = JSON.stringify(next.result); setAnalyses(old => old.map(row => row.id === activeId ? { ...row, snapshot: next } : row)); } }).catch(() => setPersistenceError("Could not save analysis changes. Check your connection."));
    };
    const timer = setTimeout(flush, 400);
    return () => { clearTimeout(timer); flush(); };
  }, [client, projectId, activeId, activeDescription, snapshotJson, restored]);
  return { description, setDescription, draftSaved, analyses, restored, setRestored, saveNew, adopt, retrySave, canRetrySave: !!failedCreate.current, open, persistenceError };
}
