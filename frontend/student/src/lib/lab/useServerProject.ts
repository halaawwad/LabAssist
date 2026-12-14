import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { webClient } from "../../../../../shared/auth/web-session";
import {
  CircuitIntents,
  circuitDataForServer,
  circuitDataForViewer,
  circuitFailure,
  type CircuitModel,
  type CircuitPublication,
  type CircuitWorkspace,
} from "../../../../../shared/circuits/contracts";
import { CATALOG_MAP } from "./catalog";
import type { Circuit, CircuitData, Project } from "./types";
const blank: Circuit = {
  id: "",
  name: "Choose or create a circuit",
  updated: 0,
  data: { parts: [], wires: [] },
  versions: [],
};
type Editor = { project: Project; past: CircuitData[]; future: CircuitData[]; dirty: boolean };
type EditAction =
  | { kind: "install"; project: Project }
  | { kind: "edit"; apply: (d: CircuitData) => CircuitData }
  | { kind: "undo" | "redo" };
function reduceEditor(state: Editor, action: EditAction): Editor {
  if (action.kind === "install")
    return { project: action.project, past: [], future: [], dirty: false };
  const active = state.project.circuits.find((c) => c.id === state.project.activeId);
  if (!active) return state;
  let data: CircuitData,
    past = state.past,
    future = state.future;
  if (action.kind === "edit") {
    data = action.apply(structuredClone(active.data));
    past = [...past.slice(-99), structuredClone(active.data)];
    future = [];
  } else if (action.kind === "undo") {
    const previous = past.at(-1);
    if (!previous) return state;
    data = structuredClone(previous);
    past = past.slice(0, -1);
    future = [...future, structuredClone(active.data)];
  } else {
    const next = future.at(-1);
    if (!next) return state;
    data = structuredClone(next);
    future = future.slice(0, -1);
    past = [...past, structuredClone(active.data)];
  }
  return {
    project: {
      ...state.project,
      circuits: state.project.circuits.map((c) => (c.id === active.id ? { ...c, data } : c)),
    },
    past,
    future,
    dirty: true,
  };
}
export function useServerProject(enabled: boolean) {
  const [workspace, setWorkspace] = useState<CircuitWorkspace>(),
    [models, setModels] = useState<CircuitModel[]>([]);
  const catalogReady = useRef(false);
  const modelRef = useRef<CircuitModel[]>([]),
    intents = useRef(new CircuitIntents()),
    lock = useRef(false);
  const [editor, dispatch] = useReducer(reduceEditor, {
    project: { name: "My circuits", circuits: [], activeId: "" },
    past: [],
    future: [],
    dirty: false,
  });
  const [loading, setLoading] = useState(enabled),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const { project, dirty } = editor,
    active = project.circuits.find((c) => c.id === project.activeId) ?? blank;
  const record = workspace?.circuits.find((c) => c.id === active.id);
  const readOnly = loading || busy || !record || record.readOnly || !!record.retiredAt;
  const install = useCallback(
    (
      w: CircuitWorkspace,
      selected?: string,
      version?: string,
      publication?: CircuitPublication,
    ) => {
      const decode = (data: CircuitData) =>
        circuitDataForViewer(data, modelRef.current, CATALOG_MAP);
      const circuits: Circuit[] = w.circuits
        .filter((c) => !c.retiredAt)
        .map((c) => ({
          ...c,
          data: decode(c.data),
          versions: c.versions.map((v) => ({ ...v, data: decode(v.data) })),
        }));
      if (publication)
        circuits.unshift({
          id: "publication:" + publication.id,
          name: publication.title,
          data: decode(publication.data),
          versions: [],
          updated: 0,
        });
      const chosen = selected ? circuits.find((c) => c.id === selected) : circuits[0];
      const saved = version ? chosen?.versions.find((v) => v.id === version) : undefined;
      let problem = "";
      if (selected && !chosen)
        problem =
          "This circuit is unavailable or archived. Choose a saved folder or restore your archived folder.";
      else if (version && !saved)
        problem = "This saved version is not available. Choose an existing version.";
      if (chosen && saved) chosen.data = structuredClone(saved.data);
      setWorkspace(w);
      setError(problem);
      dispatch({
        kind: "install",
        project: {
          name:
            w.circuits.find((c) => c.id === chosen?.id)?.projectName ??
            publication?.projectName ??
            "Personal circuits",
          circuits,
          activeId: problem ? "" : (chosen?.id ?? ""),
        },
      });
    },
    [],
  );
  const ensureCatalog = useCallback(async () => {
    if (catalogReady.current) return;
    const verified = await webClient(import.meta.env).authorizedRequest<CircuitModel[]>(
      "/circuits/catalog",
    );
    modelRef.current = verified;
    setModels(verified);
    catalogReady.current = true;
  }, []);
  const reloadWorkspace = useCallback(
    async (selected?: string) => {
      await ensureCatalog();
      const w = await webClient(import.meta.env).authorizedRequest<CircuitWorkspace>(
        "/circuits/workspace",
      );
      install(w, selected);
    },
    [install, ensureCatalog],
  );
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    setLoading(true);
    const q = new URLSearchParams(window.location.search),
      publicationId = q.get("publication");
    void Promise.all([
      webClient(import.meta.env).authorizedRequest<CircuitWorkspace>("/circuits/workspace"),
      webClient(import.meta.env).authorizedRequest<CircuitModel[]>("/circuits/catalog"),
      publicationId
        ? webClient(import.meta.env).authorizedRequest<CircuitPublication>(
            "/circuits/publications/" + publicationId,
          )
        : Promise.resolve(undefined),
    ])
      .then(([w, m, p]) => {
        if (!current) return;
        modelRef.current = m;
        catalogReady.current = true;
        setModels(m);
        install(w, q.get("circuit") ?? undefined, q.get("version") ?? undefined, p);
      })
      .catch((e) => {
        if (current) setError(circuitFailure(e));
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [enabled, install]);
  useEffect(() => {
    if (!dirty) return;
    const prevent = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", prevent);
    return () => window.removeEventListener("beforeunload", prevent);
  }, [dirty]);
  const command = async (
    input: Record<string, unknown>,
    select = active.id,
    allowDiscard = false,
  ) => {
    if (lock.current) return false;
    if (dirty && input["action"] !== "save" && !allowDiscard) {
      setError(
        "Save your edits, or save them as an independent copy, before changing this circuit.",
      );
      return false;
    }
    lock.current = true;
    setBusy(true);
    setError("");
    const body = intents.current.prepare(input, () => crypto.randomUUID());
    try {
      await ensureCatalog();
      const rows = await webClient(import.meta.env).authorizedRequest<{ id?: string }[]>(
        "/circuits/commands",
        "POST",
        body,
      );
      const creates = ["create", "fork", "duplicate"].includes(String(body["action"]));
      const selected = creates ? rows[0]?.id : body["action"] === "retire" ? undefined : select;
      await reloadWorkspace(selected);
      intents.current.complete(body);
      if (creates || ["save", "restore", "retire"].includes(String(body["action"]))) {
        const url = new URL(window.location.href);
        if (selected) url.searchParams.set("circuit", selected);
        else url.searchParams.delete("circuit");
        url.searchParams.delete("version");
        url.searchParams.delete("publication");
        window.history.replaceState({}, "", url);
      }
      return true;
    } catch (e) {
      setError(circuitFailure(e));
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const edit = (apply: (d: CircuitData) => CircuitData) => {
    if (!readOnly && !lock.current) dispatch({ kind: "edit", apply });
  };
  const save = async (label = "Saved version") => {
    if (readOnly) return false;
    try {
      return await command({
        action: "save",
        id: active.id,
        revision: record!.revision,
        data: circuitDataForServer(active.data, models, CATALOG_MAP),
        label,
      });
    } catch (e) {
      setError(circuitFailure(e));
      return false;
    }
  };
  const saveIndependentCopy = async () => {
    if (!active.id) return false;
    try {
      return await command(
        {
          action: "create",
          name: active.name + " (my copy)",
          data: circuitDataForServer(active.data, models, CATALOG_MAP),
        },
        active.id,
        true,
      );
    } catch (e) {
      setError(circuitFailure(e));
      return false;
    }
  };
  const openSavedCircuit = (id: string, versionId?: string) => {
    if (lock.current) return false;
    if (dirty) {
      setError("Save your changes before opening another circuit or version.");
      return false;
    }
    const row = workspace?.circuits.find((c) => c.id === id);
    if (!row) return false;
    if (versionId && !row.versions.some((v) => v.id === versionId)) {
      setError("Saved version unavailable");
      return false;
    }
    install(workspace!, id, versionId);
    return true;
  };
  const findPublications = useCallback(
    (search: string, cursor?: string) =>
      webClient(import.meta.env).authorizedRequest<{
        items: CircuitPublication[];
        nextCursor: string | null;
      }>(
        "/circuits/publications?search=" +
          encodeURIComponent(search) +
          (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""),
      ),
    [],
  );
  return {
    remote: true,
    workspace,
    models,
    busy,
    record,
    readOnly,
    archiveLoading: loading,
    archiveError: error,
    project,
    active,
    dirty,
    edit,
    undo: () => {
      if (!readOnly && !lock.current) dispatch({ kind: "undo" });
    },
    redo: () => {
      if (!readOnly && !lock.current) dispatch({ kind: "redo" });
    },
    canUndo: !!editor.past.length,
    canRedo: !!editor.future.length,
    save,
    saveVersion: (label: string) => save(label),
    saveIndependentCopy,
    findPublications,
    createCircuit: (name: string) => {
      if (
        dirty &&
        !window.confirm(
          "Start a new circuit and discard unsaved screen edits? Your saved versions stay unchanged.",
        )
      )
        return Promise.resolve(false);
      return command({ action: "create", name }, active.id, true);
    },
    renameCircuit: (id: string, name: string) =>
      command(
        {
          action: "rename",
          id,
          revision: workspace?.circuits.find((c) => c.id === id)?.revision,
          name,
        },
        id,
      ),
    deleteCircuit: (id: string) =>
      command({
        action: "retire",
        id,
        revision: workspace?.circuits.find((c) => c.id === id)?.revision,
      }),
    switchCircuit: (id: string) => openSavedCircuit(id),
    openSavedCircuit,
    restoreVersion: (id: string) =>
      !readOnly
        ? command({ action: "restore", id: active.id, revision: record!.revision, versionId: id })
        : Promise.resolve(false),
    command,
    reload: async (discard = false) => {
      if (lock.current) return false;
      if (dirty && !discard) {
        setError(
          "Keep your edits as an independent copy, or confirm discarding them before reloading.",
        );
        return false;
      }
      lock.current = true;
      setBusy(true);
      try {
        await reloadWorkspace(active.id);
        return true;
      } catch (e) {
        setError(circuitFailure(e));
        return false;
      } finally {
        lock.current = false;
        setBusy(false);
      }
    },
  };
}
