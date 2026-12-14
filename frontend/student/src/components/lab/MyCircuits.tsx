import { StudentCircuitLibrary } from "./StudentCircuitLibrary";
import { CircuitPublishButton, circuitPublications } from "./CircuitPublishButton";
import "./lab-electrical.css";
import { CircuitSharing } from "./CircuitSharing";
import type { ArchiveCircuit } from "../../../../../shared/circuits/archive";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  CircuitBoard,
  Clock3,
  Layers,
  Plus,
  Search,
  ArrowUpRight,
  FolderOpen,
  Menu,
  Pencil,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { WorkspaceSidebar } from "@/components/WorkspaceSidebar";
import { useProject } from "@/lib/lab/useProject";
import { useCircuitPictures } from "@/lib/lab/useCircuitPictures";
import type { CircuitData } from "@/lib/lab/types";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export function MyCircuits({
  preview = false,
  archivePreview,
}: { preview?: boolean; archivePreview?: ArchiveCircuit[] } = {}) {
  const P = useProject(archivePreview),
    navigate = useNavigate();
  const [term, setTerm] = useState("all");
  const [scope, setScope] = useState("all");
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [pages, setPages] = useState<Record<string, number>>({});
  const [menu, setMenu] = useState(false);
  const [dialog, setDialog] = useState<{ kind: "new" | "rename"; id?: string } | null>(null);
  const [name, setName] = useState("");
  const folders = useMemo(
    () =>
      P.project.circuits.map((c) => {
        const versions = [...c.versions].reverse().map((v, i) => ({ ...v, number: i + 1 }));
        if (!versions.some((v) => JSON.stringify(v.data) === JSON.stringify(c.data)))
          versions.push({
            id: "current",
            label: "Saved circuit",
            date: c.updated,
            data: c.data,
            number: versions.length + 1,
          });
        return { ...c, versions };
      }),
    [P.project.circuits],
  );
  const publishState = (id: string) => {
    const record = P.workspace?.circuits.find((r) => r.id === id);
    return {
      record,
      students:
        !!record &&
        circuitPublications(record, P.workspace?.publications ?? []).some((p) => p.active),
      team: !!record?.teamShared,
    };
  };
  const shown = folders.filter(
    (c) =>
      c.name.toLowerCase().includes(query.toLowerCase()) &&
      (term === "all" ||
        (P.workspace?.circuits.find((r) => r.id === c.id)?.termName ?? "Personal circuits") ===
          term) &&
      (!P.workspace ||
        scope === "all" ||
        (scope === "copies"
          ? !!P.workspace.circuits.find((r) => r.id === c.id)?.origin
          : scope === "published"
            ? publishState(c.id).students
            : scope === "unpublished"
              ? !publishState(c.id).students && !publishState(c.id).team
              : publishState(c.id).team)),
  );

  const entries = useMemo(
    () =>
      shown.flatMap((c) => {
        const start = pages[c.id] ?? Math.max(0, c.versions.length - 3);
        return c.versions
          .slice(start, start + 3)
          .map((v) => ({ id: `${c.id}:${v.id}`, data: v.data }));
      }),
    [shown, pages],
  );
  const pictures = useCircuitPictures(entries);

  return (
    <div className="dashboard-background student-dashboard-theme circuit-library">
      {preview ? (
        <aside className="circuit-preview-sidebar">
          <h2>LabAssist</h2>
          <p>Build · Simulate · Learn</p>
          {[
            "Dashboard",
            "My Project",
            "3D Lab",
            "Component Catalog",
            "My Circuits",
            "Inventory",
            "Team",
            "Learning Hub",
            "Messages",
            "Reports",
          ].map((label) => (
            <div key={label} className={label === "My Circuits" ? "active" : ""}>
              {label}
            </div>
          ))}
        </aside>
      ) : (
        <WorkspaceSidebar
          active="My Circuits"
          open={menu}
          onClose={() => setMenu(false)}
          onSelect={(label) => {
            void navigate({
              to: label === "3D Lab" ? "/lab" : label === "Component Catalog" ? "/catalog" : "/",
            });
          }}
        />
      )}

      <main className="circuit-library-main">
        <header className="circuit-library-heading">
          <button
            className="circuit-mobile-menu"
            aria-label="Open navigation"
            onClick={() => setMenu(true)}
          >
            <Menu />
          </button>
          <span className="circuit-heading-icon">
            <CircuitBoard />
          </span>
          <div>
            <p className="circuit-eyebrow">YOUR WORKBENCH, ORGANIZED</p>
            <h1>My Circuits</h1>
            <p>Your saved circuits. Every version, in its place.</p>
          </div>
        </header>
        <div className="circuit-library-tools">
          <span className="circuit-library-pill">
            <FolderOpen size={17} /> My circuit folders <b>{folders.length}</b>
          </span>
          <label className="circuit-library-search">
            <Search size={18} />
            <input
              aria-label="Search circuits"
              placeholder="Search circuits…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <button
            disabled={P.busy || P.archiveLoading}
            className="circuit-primary"
            onClick={() => {
              setName("");
              setDialog({ kind: "new" });
            }}
          >
            <Plus size={18} /> New circuit
          </button>
        </div>
        <div className="circuit-library-hint">
          <Layers size={16} /> Choose a folder to browse its versions. Your previous builds stay
          together.
        </div>
        {P.remote && (
          <label className="circuit-library-pill">
            Semester
            <select
              aria-label="Circuit semester"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
            >
              <option value="all">All semesters</option>
              {[
                ...new Set(
                  P.workspace?.circuits.map((c) => c.termName ?? "Personal circuits") ?? [],
                ),
              ].map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        {P.remote && (
          <>
            <div className="circuit-scope" data-current-scope={scope}>
              {["all", "unpublished", "team", "published", "students", "copies"].map((id) => (
                <button
                  key={id}
                  className={`tool-btn scope-${id}`}
                  aria-pressed={scope === id}
                  onClick={() => setScope(id)}
                >
                  {
                    {
                      all: "الكل · All",
                      students: "دارات الطلاب · Student circuits",
                      copies: "نسخي · Copies",
                      published: "مع الطلاب · Published",
                      unpublished: "شخصي · Personal",
                      team: "مع الفريق · Team",
                    }[id]
                  }
                </button>
              ))}
            </div>
            <CircuitSharing project={P} />
          </>
        )}
        {P.archiveLoading && <p role="status">Loading saved project circuits…</p>}
        {P.archiveError && <p role="alert">{P.archiveError}</p>}
        {P.readOnly && P.active?.id && (
          <p className="circuit-library-hint">
            Selected circuit is read only. You can still create a separate personal circuit.
          </p>
        )}
        {scope === "students" ? (
          <StudentCircuitLibrary project={P} />
        ) : (
          <section className="circuit-folder-grid" aria-label="Circuit folders">
            {shown.map((c) => {
              const isOpen = expanded === c.id;
              const publication = publishState(c.id);
              const start = pages[c.id] ?? Math.max(0, c.versions.length - 3);
              const cards = c.versions.slice(start, start + 3);
              return (
                <article
                  key={c.id}
                  data-students-published={publication.students}
                  data-imported-copy={!!publication.record?.origin}
                  data-team-shared={publication.team}
                  data-team-filter={scope === "team"}
                  className={`circuit-folder-item ${isOpen ? "is-open" : ""}`}
                >
                  <div
                    className="circuit-folder-art"
                    role="group"
                    aria-label={`${c.name} version cards`}
                    onMouseEnter={() => setExpanded(c.id)}
                    onMouseLeave={() => setExpanded(null)}
                    onFocusCapture={() => setExpanded(c.id)}
                    onBlurCapture={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node)) setExpanded(null);
                    }}
                  >
                    <span className="circuit-folder-back" />
                    {cards.map((v, i) => (
                      <a
                        key={v.id}
                        className="circuit-folder-paper"
                        data-circuit-picture={`${c.id}:${v.id}`}
                        style={{ "--paper": i, "--papers": cards.length } as React.CSSProperties}
                        aria-label={`Open ${c.name}, version ${v.number}: ${v.label}`}
                        title={`V${v.number} · ${v.label}`}
                        href={`/lab?circuit=${encodeURIComponent(c.id)}${v.id === "current" ? "" : `&version=${encodeURIComponent(v.id)}`}`}
                        onClick={(event) => {
                          if (
                            event.button !== 0 ||
                            event.metaKey ||
                            event.ctrlKey ||
                            event.shiftKey ||
                            event.altKey
                          )
                            return;
                          event.preventDefault();
                          if (
                            P.openSavedCircuit(c.id, v.id === "current" ? undefined : v.id) ===
                            false
                          )
                            return;
                          void navigate({
                            to: "/lab",
                            search: {
                              circuit: c.id,
                              ...(v.id === "current" ? {} : { version: v.id }),
                            },
                          });
                        }}
                      >
                        <span className="circuit-paper-label">
                          <b>V{v.number}</b>
                          {v.label}
                        </span>
                        {pictures[`${c.id}:${v.id}`] ? (
                          <img src={pictures[`${c.id}:${v.id}`]} alt="" />
                        ) : (
                          <CircuitBoard size={48} />
                        )}
                        <span className="circuit-card-open">
                          <ArrowUpRight size={14} /> Open version {v.number}
                        </span>
                      </a>
                    ))}
                    <button
                      className="circuit-folder-front"
                      aria-label={`Browse ${c.name} version cards`}
                      aria-expanded={isOpen}
                      onClick={() => setExpanded(isOpen ? null : c.id)}
                    >
                      <CircuitBoard />
                      <span>{isOpen ? "Choose a card to open" : c.name}</span>
                      <Layers size={20} />
                    </button>
                  </div>
                  <div className="circuit-folder-caption">
                    <h2 title={c.name}>{c.name}</h2>
                    {P.workspace && (
                      <small>
                        {P.workspace.circuits.find((r) => r.id === c.id)?.projectName} ·{" "}
                        {P.workspace.circuits.find((r) => r.id === c.id)?.termName ??
                          "Personal circuits"}
                      </small>
                    )}
                    <button
                      disabled={
                        P.remote
                          ? P.busy ||
                            !!P.workspace?.circuits.find((r) => r.id === c.id)?.readOnly ||
                            P.workspace?.circuits.find((r) => r.id === c.id)?.ownerId !==
                              P.workspace?.actorId
                          : P.readOnly
                      }
                      aria-label={`Rename ${c.name}`}
                      onClick={() => {
                        setName(c.name);
                        setDialog({ kind: "rename", id: c.id });
                      }}
                    >
                      <Pencil size={16} />
                    </button>
                  </div>
                  <div className="circuit-folder-sharing-state">
                    {publication.record?.origin && (
                      <span className="copy-state">
                        نسخة من {publication.record.origin.ownerName} ·{" "}
                        {publication.record.origin.title}
                      </span>
                    )}
                    {publication.students && <span className="students-state">منشور للطلاب</span>}
                    {publication.team && <span className="team-state">مع الفريق</span>}
                    {publication.record && (
                      <CircuitPublishButton project={P} record={publication.record} compact />
                    )}
                  </div>
                  <p className="circuit-folder-meta">
                    <span>
                      <Layers size={15} />
                      {c.versions.length} {c.versions.length === 1 ? "version" : "versions"}
                    </span>
                    <span>
                      <Clock3 size={15} />
                      {new Date(c.updated).toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                      })}
                    </span>
                  </p>
                  {c.versions.length > 3 && (
                    <div className="circuit-card-paging">
                      <button
                        aria-label={`Previous versions of ${c.name}`}
                        disabled={start === 0}
                        onClick={() => {
                          setPages((p) => ({ ...p, [c.id]: Math.max(0, start - 3) }));
                          setExpanded(c.id);
                        }}
                      >
                        <ChevronLeft size={16} />
                      </button>
                      <span>
                        V{start + 1}–V{Math.min(start + 3, c.versions.length)}
                      </span>
                      <button
                        aria-label={`Next versions of ${c.name}`}
                        disabled={start + 3 >= c.versions.length}
                        onClick={() => {
                          setPages((p) => ({
                            ...p,
                            [c.id]: Math.min(c.versions.length - 1, start + 3),
                          }));
                          setExpanded(c.id);
                        }}
                      >
                        <ChevronRight size={16} />
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </section>
        )}
        {!shown.length && (
          <div className="circuit-library-empty">
            <FolderOpen size={44} />
            <h2>No circuits match your search</h2>
            <p>Try another name or start a new circuit.</p>
          </div>
        )}
      </main>
      <Dialog
        open={!!dialog}
        onOpenChange={(v) => {
          if (!v) setDialog(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {dialog?.kind === "new" ? "New circuit folder" : "Rename circuit folder"}
            </DialogTitle>
          </DialogHeader>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!name.trim()) return;
              if (dialog?.kind === "new") {
                if ((await P.createCircuit(name.trim())) !== false) setDialog(null);
              } else if (dialog?.id) {
                if ((await P.renameCircuit(dialog.id, name.trim())) !== false) setDialog(null);
              }
            }}
          >
            <label className="circuit-name-field">
              Circuit name
              <input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Greenhouse controller"
                required
                maxLength={100}
              />
            </label>
            <button className="circuit-primary" type="submit" disabled={P.busy}>
              {dialog?.kind === "new" ? "Create folder" : "Save name"}
            </button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
