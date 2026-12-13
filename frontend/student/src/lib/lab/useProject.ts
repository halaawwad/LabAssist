import { useServerProject } from "./useServerProject";
import { apiMode } from "../../../../../shared/auth/web-session";
import { archiveDataForViewer, type ArchiveCircuit } from "../../../../../shared/circuits/archive";
import { CATALOG_MAP } from "./catalog";
import { useCallback, useEffect, useRef, useState } from "react";
import { uid, type Circuit, type CircuitData, type Project } from "./types";

const KEY = "hardwaremate.lab.project.v1";

function sample(): CircuitData {
  const uno = uid();
  const led = uid();
  const res = uid();
  return {
    parts: [
      { id: uno, type: "arduino-uno", x: -2, z: 0, rot: 0 },
      { id: res, type: "resistor-220", x: 3, z: 2.5, rot: 0 },
      { id: led, type: "led-red", x: 5, z: 1, rot: 0 },
    ],
    wires: [
      { id: uid(), from: { partId: uno, pin: 10 }, to: { partId: res, pin: 0 }, color: "#12a594" },
      { id: uid(), from: { partId: res, pin: 1 }, to: { partId: led, pin: 0 }, color: "#f5a524" },
      { id: uid(), from: { partId: uno, pin: 3 }, to: { partId: led, pin: 1 }, color: "#2b2f33" },
    ],
  };
}

const newCircuit = (name: string, data: CircuitData = { parts: [], wires: [] }): Circuit => ({
  id: uid(),
  name,
  data,
  versions: [],
  updated: Date.now(),
});

function initial(): Project {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    /* ignore */
  }
  const c = newCircuit("Blink LED Circuit", sample());
  return { name: "Smart Greenhouse", circuits: [c], activeId: c.id };
}

const clone = <T>(v: T): T => structuredClone(v);

function archiveProject(rows: ArchiveCircuit[]): Project {
  const circuits = rows
    .filter((c) => c.projectId === rows[0]!.projectId)
    .map((c) => ({
      ...c,
      data: archiveDataForViewer(c.data, CATALOG_MAP),
      versions: c.versions.map((v) => ({ ...v, data: archiveDataForViewer(v.data, CATALOG_MAP) })),
    }));
  return { name: rows[0]!.projectName + " · Archived demo", circuits, activeId: circuits[0]!.id };
}
export function useProject(archivePreview?: ArchiveCircuit[]) {
  const remoteEnabled = !archivePreview && apiMode(import.meta.env);
  const server = useServerProject(remoteEnabled);
  const local = useLocalProject(archivePreview, remoteEnabled);
  return remoteEnabled
    ? server
    : {
        ...local,
        remote: false,
        workspace: undefined,
        models: [],
        busy: false,
        record: undefined,
        command: async (_body: Record<string, unknown>) => false,
        reload: async (_discard = false) => {},
        saveIndependentCopy: async () => false,
        findPublications: async (_search: string, _cursor?: string) => ({
          items: [],
          nextCursor: null,
        }),
      };
}
function useLocalProject(archivePreview?: ArchiveCircuit[], disabled = false) {
  const readOnly = !!archivePreview?.length;
  const archiveError = "";
  const archiveLoading = false;
  const [project, setProject] = useState<Project>(() =>
    archivePreview?.length ? archiveProject(archivePreview) : initial(),
  );
  const [dirty, setDirty] = useState(false);
  const past = useRef<CircuitData[]>([]);
  const future = useRef<CircuitData[]>([]);
  const [, force] = useState(0);

  const active = project.circuits.find((c) => c.id === project.activeId) ?? project.circuits[0]!;

  const patchActive = useCallback(
    (fn: (c: Circuit) => Circuit) => {
      if (readOnly) return;
      setProject((p) => ({
        ...p,
        circuits: p.circuits.map((c) => (c.id === p.activeId ? fn(c) : c)),
      }));
    },
    [readOnly],
  );

  /** Apply an undoable edit to the active circuit's data. */
  const edit = useCallback(
    (fn: (d: CircuitData) => CircuitData) => {
      if (readOnly) return;
      patchActive((c) => {
        past.current.push(clone(c.data));
        if (past.current.length > 100) past.current.shift();
        future.current = [];
        return { ...c, data: fn(clone(c.data)), updated: Date.now() };
      });
      setDirty(true);
      force((n) => n + 1);
    },
    [patchActive, readOnly],
  );

  const undo = useCallback(() => {
    const prev = past.current.pop();
    if (!prev) return;
    patchActive((c) => {
      future.current.push(clone(c.data));
      return { ...c, data: prev };
    });
    setDirty(true);
    force((n) => n + 1);
  }, [patchActive]);

  const redo = useCallback(() => {
    const next = future.current.pop();
    if (!next) return;
    patchActive((c) => {
      past.current.push(clone(c.data));
      return { ...c, data: next };
    });
    setDirty(true);
    force((n) => n + 1);
  }, [patchActive]);

  const resetHistory = () => {
    past.current = [];
    future.current = [];
    force((n) => n + 1);
  };

  const save = useCallback(() => {
    if (readOnly) return;
    let stored: Project | undefined;
    try {
      stored = JSON.parse(localStorage.getItem(KEY) || "null") as Project | undefined;
    } catch {
      /* Save remains available for older storage. */
    }
    const next = {
      ...project,
      circuits: project.circuits.map((c) => {
        if (c.id !== project.activeId) return c;
        let versions = [...c.versions];
        const previous = stored?.circuits.find((old) => old.id === c.id);
        if (
          previous &&
          JSON.stringify(previous.data) !== JSON.stringify(c.data) &&
          !versions.some((v) => JSON.stringify(v.data) === JSON.stringify(previous.data))
        )
          versions = [
            {
              id: uid(),
              label: "Original saved circuit",
              date: previous.updated,
              data: clone(previous.data),
            },
            ...versions,
          ];
        if (!versions.some((v) => JSON.stringify(v.data) === JSON.stringify(c.data)))
          versions = [
            {
              id: uid(),
              label: `Version ${versions.length + 1}`,
              date: Date.now(),
              data: clone(c.data),
            },
            ...versions,
          ];
        return { ...c, versions };
      }),
    };
    localStorage.setItem(KEY, JSON.stringify(next));
    setProject(next);
    setDirty(false);
  }, [project, readOnly]);

  // persist when save() is called via state – also keep latest for version ops
  useEffect(() => {
    if (!disabled && !dirty && !readOnly) localStorage.setItem(KEY, JSON.stringify(project));
  }, [project, dirty, readOnly, disabled]);

  const createCircuit = (name: string) => {
    if (readOnly) return;
    const c = newCircuit(name);
    setProject((p) => {
      const next = { ...p, circuits: [...p.circuits, c], activeId: c.id };
      localStorage.setItem(KEY, JSON.stringify(next));
      return next;
    });
    resetHistory();
    setDirty(true);
  };
  const switchCircuit = (id: string) => {
    setProject((p) => ({ ...p, activeId: id }));
    resetHistory();
  };
  const renameCircuit = (id: string, name: string) => {
    if (readOnly) return;
    setProject((p) => {
      const next = { ...p, circuits: p.circuits.map((c) => (c.id === id ? { ...c, name } : c)) };
      localStorage.setItem(KEY, JSON.stringify(next));
      return next;
    });
  };
  const deleteCircuit = (id: string) => {
    if (readOnly) return;
    setProject((p) => {
      if (p.circuits.length <= 1) return p;
      const circuits = p.circuits.filter((c) => c.id !== id);
      return { ...p, circuits, activeId: p.activeId === id ? circuits[0]!.id : p.activeId };
    });
    resetHistory();
    setDirty(true);
  };
  const saveVersion = (label: string) => {
    if (readOnly) return;
    patchActive((c) => ({
      ...c,
      versions: [{ id: uid(), label, date: Date.now(), data: clone(c.data) }, ...c.versions],
    }));
    setDirty(false);
  };
  const openSavedCircuit = (id: string, versionId?: string) => {
    const next = {
      ...project,
      activeId: id,
      circuits: project.circuits.map((c) => {
        if (c.id !== id || !versionId) return c;
        const version = c.versions.find((v) => v.id === versionId);
        if (!version) return c;
        const versions = c.versions.some((v) => JSON.stringify(v.data) === JSON.stringify(c.data))
          ? c.versions
          : [
              { id: uid(), label: "Before opening version", date: c.updated, data: clone(c.data) },
              ...c.versions,
            ];
        return { ...c, versions, data: clone(version.data), updated: Date.now() };
      }),
    };
    if (!readOnly) localStorage.setItem(KEY, JSON.stringify(next));
    setProject(next);
    setDirty(false);
    resetHistory();
  };
  const restoreVersion = (vid: string) => {
    if (readOnly || !active.versions.some((x) => x.id === vid)) return false;
    // Restore is an explicit persisted version operation, matching the remote workflow.
    // openSavedCircuit preserves the previous head as a version when it is not already saved.
    openSavedCircuit(active.id, vid);
    return true;
  };

  return {
    readOnly,
    archiveLoading,
    archiveError,
    project,
    active,
    dirty,
    edit,
    undo,
    redo,
    canUndo: past.current.length > 0,
    canRedo: future.current.length > 0,
    save,
    createCircuit,
    switchCircuit,
    renameCircuit,
    deleteCircuit,
    saveVersion,
    restoreVersion,
    openSavedCircuit,
  };
}
