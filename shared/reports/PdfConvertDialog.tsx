import { useEffect, useRef, useState } from "react";
import { importPdfReport } from "./pdf-report-import";
import { ReportWorkspaceClient } from "./useReportWorkspace";
import type { SessionClient } from "../auth/session-client";
export function PdfConvertDialog({
  client,
  projectId,
  file,
  onClose,
  automatic = false,
}: {
  client: SessionClient;
  projectId: string;
  file: { base64: string; name: string; sha256: string };
  onClose: () => void;
  automatic?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof importPdfReport>>>(),
    [store, setStore] = useState<ReportWorkspaceClient<any>>(),
    [meta, setMeta] = useState<any>(),
    [progress, setProgress] = useState("Reading PDF…"),
    [busy, setBusy] = useState(true),
    [error, setError] = useState("");
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    let cancelled = false;
    if (!automatic) dialog.current?.showModal();
    const owner = client.account?.id;
    (async () => {
      const workspace = new ReportWorkspaceClient<any>(client, owner!, projectId, "FINAL");
      await workspace.load();
      if (
        workspace.document?.state === "SUBMITTED" ||
        !workspace.window.isOpen ||
        (workspace.window.closesAt && Date.parse(workspace.window.closesAt) <= Date.now())
      )
        throw Error("Your supervisor must open or reopen this report first.");
      if (automatic && !workspace.document?.content?.importedSourceId && workspace.document?.content?.convertedFrom?.sha256 === file.sha256) { onClose(); return; }
      const project = await client.authorizedRequest<any>("/projects/" + projectId);
      const parsed = await importPdfReport(
        Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0)),
        (n, total) => {
          if (active.current) setProgress(`Reading page ${n} / ${total}`);
        },
      );
      if (cancelled || client.account?.id !== owner) return;
      const previous = workspace.document?.content?.meta ?? {};
      const nextMeta = {
        ...previous,
        title:
          previous.title && previous.title !== file.name.replace(/\.pdf$/i, "")
            ? previous.title
            : project.name,
        specialization: previous.specialization ?? "",
        department: previous.department ?? "",
        supervisor: project.supervisors.map((s: any) => s.name).join(" / "),
        students: project.students.map((s: any) => ({
          name: s.name,
          number: s.universityNumber ?? "",
        })),
        date: previous.date ?? new Date().toISOString().slice(0, 10),
      };
      if (automatic) {
        setProgress("Saving text, images and tables in the report editor…");
        await workspace.save(
          {
            meta: nextMeta,
            sections: parsed.sections,
            convertedFrom: { name: file.name, sha256: file.sha256, pages: parsed.pages },
            conversionWarnings: parsed.warnings,
          },
          { detachImportedSource: true },
        );
        if (cancelled || client.account?.id !== owner) return;
        window.dispatchEvent(
          new CustomEvent("labassist-report-imported", { detail: { projectId, kind: "FINAL" } }),
        );
        onClose();
        return;
      }
      setMeta(nextMeta);
      setStore(workspace);
      setPreview(parsed);
    })()
      .catch((e) => {
        if (!cancelled) setError(e.message);
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });
    return () => {
      cancelled = true;
      active.current = false;
    };
  }, [client, projectId, file.sha256]);
  async function save() {
    if (!store || !preview || busy) return;
    setBusy(true);
    setError("");
    try {
      setProgress("Saving editable report and images…");
      await store.save(
        {
          meta,
          sections: preview.sections,
          convertedFrom: { name: file.name, sha256: file.sha256, pages: preview.pages },
          conversionWarnings: preview.warnings,
        },
        { detachImportedSource: true },
      );
      if (!active.current) return;
      window.dispatchEvent(
        new CustomEvent("labassist-report-imported", { detail: { projectId, kind: "FINAL" } }),
      );
      onClose();
    } catch (e) {
      if (active.current)
        setError(
          e instanceof Error
            ? e.message
            : "Could not save conversion. Original PDF remains unchanged.",
        );
    } finally {
      if (active.current) setBusy(false);
    }
  }
  if (automatic)
    return (
      <div className="reports-notice" aria-label="Importing PDF into report editor">
        {busy && <p role="status">{progress} · نقل التقرير إلى المحرّر</p>}
        {error && (
          <p role="alert">
            {error} · لم يكتمل النقل؛ الملف الأصلي محفوظ. أعيدي تحميل الصفحة للمحاولة.
          </p>
        )}
      </div>
    );
  return (
    <dialog
      ref={dialog}
      className="pdf-edit-dialog pdf-convert-dialog"
      aria-label="Import PDF into report editor"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <header>
        <div>
          <h2>Import into report editor</h2>
          <p>
            Review the extracted content before replacing the current draft. Your original PDF and
            earlier versions remain in history.
          </p>
        </div>
        <button disabled={busy} onClick={onClose}>
          Close
        </button>
      </header>
      {busy && <p role="status">{progress}</p>}
      {error && <p role="alert">{error}</p>}
      {preview && (
        <>
          <p>
            {preview.pages} pages ·{" "}
            {preview.sections.reduce(
              (n, s) =>
                n + s.blocks.filter((b) => b.kind === "paragraph" || b.kind === "heading").length,
              0,
            )}{" "}
            text blocks · {preview.images} images · {preview.tables} detected tables
          </p>
          <p>
            Our university cover and automatic contents/figure/table indexes replace the original
            cover and index pages.
          </p>
          {preview.warnings.map((w) => (
            <p key={w} className="report-conversion-warning">
              {w}
            </p>
          ))}
          <div className="report-conversion-sections">
            {preview.sections.map((s) => (
              <details key={s.id}>
                <summary>
                  {s.title} · {s.blocks.length} blocks
                </summary>
                {s.blocks.map((b) =>
                  b.kind === "image" ? (
                    <figure key={b.id}>
                      <img src={b.url} alt={b.text} />
                      <figcaption>{b.text}</figcaption>
                    </figure>
                  ) : b.kind === "table" ? (
                    <table key={b.id}>
                      <tbody>
                        {b.rows?.map((row, i) => (
                          <tr key={i}>
                            {row.map((v, j) => (
                              <td key={j}>{v}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <p key={b.id}>{b.text}</p>
                  ),
                )}
              </details>
            ))}
          </div>
          <button className="report-action-button" disabled={busy} onClick={() => void save()}>
            Use in report editor · اعتماد بالمحرر الأصلي
          </button>
        </>
      )}
    </dialog>
  );
}
