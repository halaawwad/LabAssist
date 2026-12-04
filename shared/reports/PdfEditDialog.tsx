import { useEffect, useRef, useState } from "react";
import { openPdf, pageText, buildEditedPdf, type PdfChange, type PdfTextBox } from "./pdf-edit";
import type { SessionClient } from "../auth/session-client";
export function PdfEditDialog({
  client,
  projectId,
  file,
  onClose,
}: {
  client: SessionClient;
  projectId: string;
  file: { base64: string; name: string; sha256: string };
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    canvas = useRef<HTMLCanvasElement>(null);
  const [pdf, setPdf] = useState<Awaited<ReturnType<typeof openPdf>>>(),
    [page, setPage] = useState(1),
    [boxes, setBoxes] = useState<PdfTextBox[]>([]),
    [bounds, setBounds] = useState({ width: 595, height: 842 });
  const [changes, setChanges] = useState<PdfChange[]>([]),
    [draft, setDraft] = useState<PdfChange>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [revision, setRevision] = useState<number>(),
    [ready, setReady] = useState(false);
  const bytes = () => Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0));
  useEffect(() => {
    dialog.current?.showModal();
    let active = true;
    let loaded: Awaited<ReturnType<typeof openPdf>> | undefined;
    Promise.all([
      openPdf(bytes()),
      client.authorizedRequest<any>(`/projects/${projectId}/report-workspaces/FINAL`),
      client.authorizedRequest<any>(`/projects/${projectId}/report-workspaces/FINAL/window`),
    ])
      .then(([doc, workspace, window]) => {
        loaded = doc;
        if (!active) {
          void doc.dispose();
          return;
        }
        if (
          workspace.state === "SUBMITTED" ||
          !window.isOpen ||
          (window.closesAt && Date.parse(window.closesAt) <= Date.now())
        )
          throw Error("Editing is closed. Ask your supervisor to open or reopen the report.");
        setPdf(doc);
        setRevision(workspace.revision ?? -1);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
      void loaded?.dispose();
    };
  }, [client, projectId, file.sha256]);
  useEffect(() => {
    if (!pdf) return;
    let active = true;
    let render: any;
    setReady(false);
    setDraft(undefined);
    (async () => {
      const p = await pdf.getPage(page),
        v = p.getViewport({ scale: 1 }),
        c = canvas.current;
      if (!c || !active) return;
      const large = p.getViewport({ scale: 1.5 });
      c.width = Math.ceil(large.width);
      c.height = Math.ceil(large.height);
      render = p.render({ canvas: c, canvasContext: c.getContext("2d")!, viewport: large });
      await render.promise;
      const text = await pageText(pdf, page);
      if (active) {
        setBounds({ width: v.width, height: v.height });
        setBoxes(text);
        setReady(true);
      }
    })().catch((e) => {
      if (active) setError(e.message);
    });
    return () => {
      active = false;
      render?.cancel();
    };
  }, [pdf, page]);
  const paperAt = (box: { x: number; y: number }) => {
    try {
      const c = canvas.current;
      if (!c) return "#ffffff";
      const pixel = c
        .getContext("2d")!
        .getImageData(
          Math.max(0, Math.min(c.width - 1, Math.floor(((box.x - 2) * c.width) / bounds.width))),
          Math.max(0, Math.min(c.height - 1, Math.floor(((box.y - 2) * c.height) / bounds.height))),
          1,
          1,
        ).data;
      return "#" + Array.from(pixel.slice(0, 3), (n) => n.toString(16).padStart(2, "0")).join("");
    } catch {
      return "#ffffff";
    }
  };
  const select = (box: PdfTextBox) =>
    setDraft(
      changes.find((c) => c.page === page && c.id === box.id) ?? {
        ...box,
        page,
        color: "#111111",
        background: paperAt(box),
      },
    );
  async function save() {
    if (revision === undefined || !changes.length || busy) return;
    const owner = client.account?.id;
    setBusy(true);
    setError("");
    try {
      const edited = await buildEditedPdf(bytes(), changes);
      if (client.account?.id !== owner) return;
      const form = new FormData();
      form.append(
        "file",
        new Blob([edited as BlobPart], { type: "application/pdf" }),
        file.name.replace(/(?:-edited)*\.pdf$/i, "") + "-edited.pdf",
      );
      form.append("expectedRevision", String(revision));
      await client.authorizedRequest(`/projects/${projectId}/report-imports/FINAL`, "POST", form);
      if (client.account?.id !== owner) return;
      window.dispatchEvent(
        new CustomEvent("labassist-report-imported", { detail: { projectId, kind: "FINAL" } }),
      );
      onClose();
    } catch (e) {
      setError(
        (e as any).status === 409
          ? "The report changed or was locked. Close and reload before editing again."
          : e instanceof Error
            ? e.message
            : "Could not save the edited PDF.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="pdf-edit-dialog"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      aria-label="Edit uploaded PDF"
    >
      <header>
        <div>
          <h2>Edit PDF · تعديل الملف</h2>
          <p>
            Choose text to replace, or click an empty area to add text. Apply each change, then save
            a new project draft.
          </p>
          <small>
            Fixed page layout. Links and form fields on edited pages become static. The original
            stays in version history.
          </small>
        </div>
        <button disabled={busy} onClick={onClose}>
          Close
        </button>
      </header>
      <nav>
        <button disabled={!pdf || page === 1 || busy} onClick={() => setPage((p) => p - 1)}>
          Previous
        </button>
        <label>
          Page{" "}
          <input
            type="number"
            min={1}
            max={pdf?.numPages ?? 1}
            value={page}
            disabled={!pdf || busy}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (n >= 1 && n <= pdf!.numPages) setPage(n);
            }}
          />{" "}
          / {pdf?.numPages ?? "—"}
        </label>
        <button
          disabled={!pdf || page === pdf.numPages || busy}
          onClick={() => setPage((p) => p + 1)}
        >
          Next
        </button>
        <span>{changes.length} applied changes</span>
        <button
          disabled={busy || !changes.length || revision === undefined}
          onClick={() => void save()}
        >
          {busy ? "Saving…" : "Save edited PDF"}
        </button>
      </nav>
      {error && <p role="alert">{error}</p>}
      <div className="pdf-edit-layout">
        <div
          className="pdf-edit-page"
          style={{ aspectRatio: `${bounds.width}/${bounds.height}` }}
          onClick={(e) => {
            if (!ready || busy || e.target !== e.currentTarget) return;
            const r = e.currentTarget.getBoundingClientRect();
            setDraft({
              id: -Date.now(),
              page,
              text: "",
              x: ((e.clientX - r.left) * bounds.width) / r.width,
              y: ((e.clientY - r.top) * bounds.height) / r.height,
              width: Math.min(220, bounds.width - ((e.clientX - r.left) * bounds.width) / r.width),
              height: 60,
              size: 12,
              color: "#111111",
              background: "#ffffff",
            });
          }}
        >
          <canvas ref={canvas} />
          {ready &&
            boxes.map((box) => (
              <button
                key={box.id}
                className="pdf-text-hit"
                style={{
                  left: (box.x / bounds.width) * 100 + "%",
                  top: (box.y / bounds.height) * 100 + "%",
                  width: (box.width / bounds.width) * 100 + "%",
                  height: (box.height / bounds.height) * 100 + "%",
                }}
                aria-label={"Edit text: " + box.text.slice(0, 70)}
                title={box.text}
                disabled={busy}
                onClick={() => select(box)}
              />
            ))}
          {changes
            .filter((c) => c.page === page)
            .map((c) => (
              <button
                key={c.id}
                className="pdf-edit-preview"
                onClick={() => setDraft(c)}
                style={{
                  left: (c.x / bounds.width) * 100 + "%",
                  top: (c.y / bounds.height) * 100 + "%",
                  width: (c.width / bounds.width) * 100 + "%",
                  height: (c.height / bounds.height) * 100 + "%",
                  fontSize: (c.size / bounds.width) * 100 + "cqw",
                  color: c.color,
                  background: c.background,
                }}
              >
                {c.text}
              </button>
            ))}
        </div>
        <aside>
          {draft ? (
            <>
              <h3>Selected text</h3>
              <textarea
                aria-label="Replacement text"
                dir="auto"
                rows={6}
                value={draft.text}
                disabled={busy}
                onChange={(e) => setDraft({ ...draft, text: e.target.value })}
              />
              {(["size", "width", "height"] as const).map((key) => (
                <label key={key}>
                  {key}
                  <input
                    type="number"
                    min={key === "size" ? 4 : 1}
                    max={
                      key === "size"
                        ? 72
                        : key === "width"
                          ? bounds.width - draft.x
                          : bounds.height - draft.y
                    }
                    value={Math.round(draft[key] * 10) / 10}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        [key]: Math.max(
                          1,
                          Math.min(
                            key === "size"
                              ? 72
                              : key === "width"
                                ? bounds.width - draft.x
                                : bounds.height - draft.y,
                            Number(e.target.value),
                          ),
                        ),
                      })
                    }
                  />
                </label>
              ))}
              <label>
                Text color
                <input
                  type="color"
                  value={draft.color}
                  onChange={(e) => setDraft({ ...draft, color: e.target.value })}
                />
              </label>
              <label>
                Background
                <input
                  type="color"
                  value={draft.background}
                  onChange={(e) => setDraft({ ...draft, background: e.target.value })}
                />
              </label>
              <button
                disabled={busy}
                onClick={() => {
                  setChanges((cs) => [
                    ...cs.filter((c) => !(c.page === page && c.id === draft.id)),
                    draft,
                  ]);
                  setDraft(undefined);
                }}
              >
                Apply text change
              </button>
              <button
                disabled={busy}
                onClick={() => {
                  setChanges((cs) => cs.filter((c) => !(c.page === page && c.id === draft.id)));
                  setDraft(undefined);
                }}
              >
                Discard this change
              </button>
            </>
          ) : (
            <p>
              Select text on the page, or click an empty area. Image-only text requires placing a
              replacement box manually.
            </p>
          )}
          <p>
            Arabic and English supported. Changing the PDF creates a new version and requires a new
            AI review.
          </p>
        </aside>
      </div>
    </dialog>
  );
}
