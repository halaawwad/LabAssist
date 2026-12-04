import "./report-panels.css";
import { Upload, FileText, Presentation, CheckCircle2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { SessionClient } from "../auth/session-client";
export function ReportImportPanel({
  client,
  projectId,
  kind,
  archived = false,
  onSaved,
  showSections = true,
}: {
  client: SessionClient;
  projectId: string;
  kind: "FINAL" | "PRESENTATION";
  archived?: boolean;
  onSaved?: () => void;
  showSections?: boolean;
}) {
  const [revision, setRevision] = useState<number | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [name, setName] = useState(""),
    [justSaved, setJustSaved] = useState(false),
    [sections, setSections] = useState<any[]>([]);
  const [importVersion, setImportVersion] = useState(0);
  useEffect(() => {
    const listener = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (
        detail?.projectId === projectId &&
        detail?.kind === kind &&
        detail?.origin !== "upload-panel"
      )
        setImportVersion((n) => n + 1);
    };
    window.addEventListener("labassist-report-imported", listener);
    window.addEventListener("labassist-report-restored", listener);
    return () => {
      window.removeEventListener("labassist-report-imported", listener);
      window.removeEventListener("labassist-report-restored", listener);
    };
  }, [projectId, kind]);
  const input = useRef<HTMLInputElement>(null);
  const [blocked, setBlocked] = useState("");
  const owner = client.account?.id;
  useEffect(() => {
    let active = true;
    setRevision(null);
    setBlocked("");
    setName("");
    setJustSaved(false);
    setSections([]);
    Promise.all([
      client.authorizedRequest<any>("/projects/" + projectId + "/report-workspaces/" + kind),
      client.authorizedRequest<any>(
        "/projects/" + projectId + "/report-sources/" + kind + "/sections",
      ),
      client.authorizedRequest<any>(
        "/projects/" + projectId + "/report-workspaces/" + kind + "/window",
      ),
    ])
      .then(([d, s, window]) => {
        if (active) {
          if (!window.isOpen || (window.closesAt && Date.parse(window.closesAt) <= Date.now()))
            setBlocked(
              "Uploads are closed. Ask your supervisor to open submissions for this project.",
            );
          if (d?.state === "SUBMITTED")
            setBlocked(
              "Already submitted. Your supervisor must reopen this report before replacing the file.",
            );
          setRevision(d?.revision ?? -1);
          setSections(s.sections ?? []);
          setName(s.name ?? "");
        }
      })
      .catch(() => {
        if (active) setError("Could not load report. Retry by refreshing.");
      });
    return () => {
      active = false;
    };
  }, [client, projectId, kind, owner, importVersion]);
  if (archived || client.account?.role !== "STUDENT") return null;
  return (
    <section className="report-upload-card" aria-label="Upload existing report">
      <div className="report-upload-heading">
        <span className="report-action-icon">
          {kind === "FINAL" ? <FileText size={22} /> : <Presentation size={22} />}
        </span>
        <div>
          <span className="report-action-eyebrow">BRING YOUR WORK</span>
          <h3>{kind === "FINAL" ? "Have a finished report?" : "Have a presentation ready?"}</h3>
          <p>
            {kind === "FINAL"
              ? "Upload your PDF to preview and review it here."
              : "Import your PowerPoint with its original slides."}
          </p>
        </div>
      </div>
      <div className="report-upload-action">
        <button
          className="report-action-button"
          type="button"
          disabled={busy || revision === null || !!blocked}
          onClick={() => input.current?.click()}
        >
          <Upload size={16} aria-hidden="true" />
          {busy ? "Uploading…" : kind === "FINAL" ? "Choose PDF" : "Choose PowerPoint"}
        </button>
        <span>
          {kind === "FINAL" ? "PDF" : ".PPTX"} <i /> Up to 100 MB <i /> Saved to your team
        </span>
      </div>
      <input
        ref={input}
        className="report-file-input"
        aria-label={kind === "FINAL" ? "Upload final report PDF" : "Upload presentation PPTX"}
        type="file"
        accept={kind === "FINAL" ? ".pdf" : ".pptx"}
        disabled={busy || revision === null || !!blocked}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setJustSaved(false);
          setName("");
          if (kind === "PRESENTATION" && !/\.pptx$/i.test(file.name)) {
            setError(
              "This is an older .ppt file. Open it in PowerPoint → Save As → .pptx, then upload again. Nothing was uploaded. / احفظي ملف .ppt بصيغة .pptx ثم ارفعيه؛ لم يتم رفع هذا الملف.",
            );
            return;
          }
          if (file.size > 100000000) {
            setError("Maximum file size: 100 MB");
            return;
          }
          const account = client.account?.id;
          setBusy(true);
          setError("");
          try {
            const latest: any = await client.authorizedRequest(
              "/projects/" + projectId + "/report-workspaces/" + kind,
            );
            const form = new FormData();
            form.append("file", file);
            form.append("expectedRevision", String(latest.revision ?? -1));
            const result = await client.authorizedRequest<any>(
              "/projects/" + projectId + "/report-imports/" + kind,
              "POST",
              form,
            );
            if (client.account?.id !== account) return;
            setRevision(result.document.revision);
            setName(result.name);
            setJustSaved(true);
            setSections(result.sections);
            onSaved?.();
            window.dispatchEvent(
              new CustomEvent("labassist-report-imported", {
                detail: { projectId, kind, origin: "upload-panel" },
              }),
            );
          } catch (cause) {
            const status = (cause as { status?: number }).status;
            setError(
              status === 409
                ? "The report is locked or changed. Refresh its status; your supervisor may need to open or reopen it."
                : status === 413
                  ? "The file is too large. Choose a file up to 100 MB."
                  : status === 400
                    ? "This file could not be read. Choose a valid, unlocked PDF or PowerPoint."
                    : status === 0
                      ? "Connection interrupted. Your file is not confirmed saved; retry after reconnecting."
                      : "Could not upload. Check the file and connection; reload if another teammate saved. / تعذر الرفع؛ تحققي من الملف والاتصال، وحدّثي إذا حفظت زميلتك.",
            );
          } finally {
            setBusy(false);
          }
        }}
      />
      {blocked && (
        <p className="report-upload-locked" role="status">
          {blocked}{" "}
          <button type="button" onClick={() => location.reload()}>
            Refresh status
          </button>
        </p>
      )}
      {busy && <p role="status">Uploading and reading file… · جارٍ رفع وقراءة الملف</p>}
      {error && <p role="alert">{error}</p>}
      {name && (
        <p className="report-upload-saved">
          <CheckCircle2 size={15} />{" "}
          {justSaved
            ? "Saved draft · مسودة محفوظة:"
            : "Previously saved file · الملف المحفوظ سابقًا:"}{" "}
          {name}
        </p>
      )}
      {showSections &&
        kind === "FINAL" &&
        sections.map((s) => (
          <details key={s.id}>
            <summary>
              {s.id} ·{" "}
              {s.pages?.length ? "Pages " + s.pages.join(", ") : "Verify manually · تحقق يدوي"}
            </summary>
            <p>{s.requirement}</p>
            <p style={{ whiteSpace: "pre-wrap" }}>
              {s.extract ||
                "No searchable evidence detected. Image-only PDFs require manual verification."}
            </p>
          </details>
        ))}
    </section>
  );
}
