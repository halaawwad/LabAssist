import { CATALOG_MAP } from "@/lib/lab/catalog";
import { circuitDataForServer } from "../../../../../shared/circuits/contracts";
import type { CircuitPublication } from "../../../../../shared/circuits/contracts";
import type { Project } from "@/lib/lab/types";
import { useEffect, useRef, useState } from "react";
import type { useProject } from "@/lib/lab/useProject";
export function CircuitSharing({ project: P }: { project: ReturnType<typeof useProject> }) {
  const [team, setTeam] = useState("");
  const [search, setSearch] = useState("");
  const [publications, setPublications] = useState<CircuitPublication[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [searchBusy, setSearchBusy] = useState(false),
    [searchError, setSearchError] = useState("");
  const findPublications = P.findPublications;
  const epoch = useRef(0),
    moreLock = useRef(false);
  useEffect(() => {
    if (!P.remote || !P.workspace) return;
    const request = ++epoch.current;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      setSearchBusy(true);
      setSearchError("");
      setPublications([]);
      setCursor(null);
      void findPublications(search)
        .then((result) => {
          if (!active || request !== epoch.current) return;
          setPublications(result.items);
          setCursor(result.nextCursor);
        })
        .catch(() => {
          if (active && request === epoch.current)
            setSearchError("Could not load the published library. Retry the search.");
        })
        .finally(() => {
          if (active && request === epoch.current) setSearchBusy(false);
        });
    });
    return () => {
      active = false;
    };
  }, [search, P.remote, P.workspace, findPublications]);
  const loadMore = async () => {
    if (!cursor || moreLock.current) return;
    moreLock.current = true;
    const request = epoch.current;
    setSearchBusy(true);
    try {
      const result = await P.findPublications(search, cursor);
      if (request !== epoch.current) return;
      setPublications((rows) => [
        ...rows,
        ...result.items.filter((item) => !rows.some((row) => row.id === item.id)),
      ]);
      setCursor(result.nextCursor);
    } catch {
      if (request === epoch.current) setSearchError("Could not load more circuits. Retry.");
    } finally {
      moreLock.current = false;
      if (request === epoch.current) setSearchBusy(false);
    }
  };
  if (!P.remote || !P.workspace) return null;
  let localDrafts: Project | undefined;
  try {
    localDrafts = JSON.parse(
      localStorage.getItem("hardwaremate.lab.project.v1") || "null",
    ) as Project;
  } catch {
    /* Leave malformed browser backups untouched. */
  }
  const w = P.workspace,
    r = P.record,
    owner = r?.ownerId === w.actorId;
  const action = (body: Record<string, unknown>) => {
    if (P.dirty) {
      window.alert("Save your circuit edits first.");
      return;
    }
    void P.command(body);
  };
  return (
    <details className="circuit-sharing">
      <summary>Team sharing · Published circuits · Copy requests</summary>
      <div className="circuit-sharing-content">
        <p>Saved to your account. Published versions stay unchanged when you edit your circuit.</p>
        <button
          className="tool-btn"
          disabled={P.busy}
          onClick={() => {
            if (
              !P.dirty ||
              window.confirm("Reload the saved version and discard the unsaved screen edits?")
            )
              void P.reload(true);
          }}
        >
          Reload saved circuits
        </button>
        {P.active.id && (
          <button
            className="tool-btn"
            disabled={P.busy}
            onClick={() => void P.saveIndependentCopy()}
          >
            Save my edits as an independent copy
          </button>
        )}
        {r && (
          <button
            className="tool-btn"
            disabled={P.busy || P.dirty}
            onClick={() => action({ action: "duplicate", id: r.id, name: r.name + " (copy)" })}
          >
            Duplicate saved circuit
          </button>
        )}
        {owner && r && !r.readOnly && (
          <section>
            <h3>Share this circuit with your team</h3>
            <select
              aria-label="Team project"
              value={team || r.projectId || ""}
              onChange={(e) => setTeam(e.target.value)}
            >
              <option value="">Choose your project</option>
              {w.projects
                .filter((p) => !["COMPLETED", "ARCHIVED"].includes(p.status))
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {p.termName}
                  </option>
                ))}
            </select>
            <button
              className="tool-btn"
              disabled={P.busy || (!r.teamShared && !team && !r.projectId)}
              onClick={() =>
                action({
                  action: "share",
                  id: r.id,
                  revision: r.revision,
                  enabled: !r.teamShared,
                  projectId: team || r.projectId,
                })
              }
            >
              {r.teamShared ? "Stop sharing with team" : "Share with team"}
            </button>
            <p>
              Team members can save new versions. Only the owner changes sharing and publication.
            </p>
          </section>
        )}
        {owner && r && (
          <section>
            <h3>Publish a saved version</h3>
            <button
              className="tool-btn"
              disabled={P.busy || P.dirty}
              onClick={() =>
                action({
                  action: "publish",
                  id: r.id,
                  versionId: r.headVersion,
                  name: r.name,
                  mode: "VIEW",
                })
              }
            >
              Publish · View only
            </button>
            <button
              className="tool-btn"
              disabled={P.busy || P.dirty}
              onClick={() =>
                action({
                  action: "publish",
                  id: r.id,
                  versionId: r.headVersion,
                  name: r.name,
                  mode: "COPY",
                })
              }
            >
              Publish · Allow copies
            </button>
          </section>
        )}
        <section>
          <h3>Student circuit library</h3>
          <input
            aria-label="Search published circuits"
            placeholder="Search project, student or component…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {publications.map((p) => (
            <article key={p.id}>
              <strong>{p.title}</strong>
              <p>
                {p.ownerName} · {p.projectName ?? "Personal"} ·{" "}
                {p.copyMode === "COPY" ? "Copy allowed" : "View only"}
                {!p.active ? " · Withdrawn" : ""}
              </p>
              {p.active && (
                <>
                  <a className="tool-btn" href={"/lab?publication=" + p.id}>
                    View published version
                  </a>
                  {p.copyMode === "COPY" ||
                  p.archived ||
                  w.requests.some(
                    (r) =>
                      r.publicationId === p.id &&
                      r.studentId === w.actorId &&
                      r.status === "APPROVED",
                  ) ? (
                    <button
                      className="tool-btn"
                      disabled={P.busy}
                      onClick={() =>
                        action({ action: "fork", id: p.id, requestKey: crypto.randomUUID() })
                      }
                    >
                      Create independent copy
                    </button>
                  ) : (
                    <button
                      className="tool-btn"
                      disabled={
                        P.busy ||
                        w.requests.some(
                          (r) => r.publicationId === p.id && r.studentId === w.actorId,
                        )
                      }
                      onClick={() => action({ action: "request-copy", id: p.id })}
                    >
                      Request editable copy
                    </button>
                  )}
                </>
              )}
              {p.ownerId === w.actorId && (
                <>
                  <button
                    className="tool-btn"
                    disabled={P.busy}
                    onClick={() =>
                      action({
                        action: "publication-access",
                        id: p.id,
                        revision: p.revision,
                        mode: p.copyMode === "COPY" ? "VIEW" : "COPY",
                        enabled: p.active,
                      })
                    }
                  >
                    {p.copyMode === "COPY" ? "Require copy approval" : "Allow direct copies"}
                  </button>
                  <button
                    className="tool-btn"
                    disabled={P.busy}
                    onClick={() =>
                      action({
                        action: "publication-access",
                        id: p.id,
                        revision: p.revision,
                        mode: p.copyMode,
                        enabled: !p.active,
                      })
                    }
                  >
                    {p.active ? "Withdraw publication" : "Republish"}
                  </button>
                </>
              )}
            </article>
          ))}
        </section>
        <div>
          {searchBusy && <p role="status">Loading published circuits…</p>}
          {searchError && <p role="alert">{searchError}</p>}
          {cursor && (
            <button className="tool-btn" disabled={searchBusy} onClick={() => void loadMore()}>
              Load more published circuits
            </button>
          )}
        </div>
        <section>
          <h3>Browser drafts from the previous editor</h3>
          <p>These stay on this device until you choose to import a copy into this account.</p>
          {localDrafts?.circuits?.map((c) => (
            <article key={c.id}>
              <strong>{c.name}</strong>
              <p>
                {c.data.parts.length} components · {c.versions.length} browser versions
              </p>
              <button
                className="tool-btn"
                disabled={P.busy}
                onClick={() => {
                  try {
                    action({
                      action: "create",
                      requestKey: crypto.randomUUID(),
                      name: c.name,
                      data: circuitDataForServer(c.data, P.models, CATALOG_MAP),
                    });
                  } catch (e) {
                    window.alert(
                      e instanceof Error ? e.message : "Could not import this browser draft",
                    );
                  }
                }}
              >
                Import independent copy
              </button>
            </article>
          ))}
        </section>
        <section>
          <h3>Archived personal folders</h3>
          {w.circuits
            .filter((c) => c.retiredAt && c.ownerId === w.actorId)
            .map((c) => (
              <article key={c.id}>
                <strong>{c.name}</strong>
                <button
                  className="tool-btn"
                  disabled={P.busy}
                  onClick={() => action({ action: "unretire", id: c.id, revision: c.revision })}
                >
                  Restore folder
                </button>
              </article>
            ))}
        </section>
        <section>
          <h3>Copy requests</h3>
          {!w.requests.length && <p>No copy requests.</p>}
          {w.requests.map((q) => (
            <article key={q.id}>
              <strong>{q.title}</strong>
              <p>
                {q.studentName} · {q.status}
              </p>
              {q.ownerId === w.actorId && q.status === "PENDING" && (
                <>
                  <button
                    className="tool-btn"
                    disabled={P.busy}
                    onClick={() =>
                      action({
                        action: "decide-copy",
                        id: q.id,
                        revision: q.revision,
                        approve: true,
                      })
                    }
                  >
                    Approve
                  </button>
                  <button
                    className="tool-btn"
                    disabled={P.busy}
                    onClick={() =>
                      action({
                        action: "decide-copy",
                        id: q.id,
                        revision: q.revision,
                        approve: false,
                      })
                    }
                  >
                    Decline
                  </button>
                </>
              )}
            </article>
          ))}
        </section>
      </div>
    </details>
  );
}
