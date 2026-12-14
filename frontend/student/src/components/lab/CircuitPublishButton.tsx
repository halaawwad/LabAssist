import { useEffect, useState } from "react";
import { Upload } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { webClient } from "../../../../../shared/auth/web-session";
import type { useProject } from "@/lib/lab/useProject";
import type {
  CircuitRecord,
  CircuitPublication,
  CircuitWorkspace,
} from "../../../../../shared/contracts/circuits";
export function circuitPublications(record: CircuitRecord, publications: CircuitPublication[]) {
  const versions = new Set([record.headVersion, ...record.versions.map((v) => v.id)]);
  return publications.filter((p) => p.ownerId === record.ownerId && versions.has(p.versionId));
}
export function CircuitPublishButton({
  project: P,
  record = P.record,
  compact = false,
}: {
  project: ReturnType<typeof useProject>;
  record?: CircuitRecord | undefined;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false),
    [students, setStudents] = useState(false),
    [team, setTeam] = useState(false),
    [projectId, setProjectId] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const workspace = P.workspace,
    owned = !!record && record.ownerId === workspace?.actorId,
    publications = record ? circuitPublications(record, workspace?.publications ?? []) : [],
    published = publications.some((p) => p.active);
  useEffect(() => {
    if (open && record) {
      setStudents(published);
      setTeam(record.teamShared);
      const teams =
        workspace?.projects.filter((p) => !["COMPLETED", "ARCHIVED"].includes(p.status)) ?? [];
      setProjectId(record.projectId ?? (teams.length === 1 ? teams[0]!.id : ""));
      setError("");
    }
  }, [open, record?.id]);
  if (!P.remote || !owned || !record) return null;
  async function apply() {
    if (!record || !workspace || busy) return;
    setBusy(true);
    setError("");
    try {
      if (team && !projectId) throw Error("اختَر فريق المشروع أولًا.");
      if (P.dirty) throw Error("احفظ تعديلات الدارة أولًا · Save circuit edits first.");
      let latest = await webClient(import.meta.env).authorizedRequest<CircuitWorkspace>(
        "/circuits/workspace",
      );
      let r = latest.circuits.find((x) => x.id === record.id);
      if (!r || r.ownerId !== latest.actorId || r.readOnly)
        throw Error("الدارة للعرض فقط أو تغيرت صلاحياتك.");
      const pubs = circuitPublications(r, latest.publications),
        active = pubs.filter((p) => p.active);
      const command = async (body: Record<string, unknown>) => {
        if ((await P.command(body, P.active.id)) === false)
          throw Error("تعذر حفظ كل إعدادات النشر. قد يكون جزء منها حُفظ؛ أعد فتح الخيارات للتحقق.");
      };
      if (students && !active.length) {
        const old = pubs.find((p) => p.versionId === r!.headVersion);
        if (old)
          await command({
            action: "publication-access",
            id: old.id,
            revision: old.revision,
            mode: old.copyMode,
            enabled: true,
          });
        else
          await command({
            action: "publish",
            id: r.id,
            versionId: r.headVersion,
            name: r.name,
            mode: "VIEW",
          });
      }
      if (!students)
        for (const pub of active)
          await command({
            action: "publication-access",
            id: pub.id,
            revision: pub.revision,
            mode: pub.copyMode,
            enabled: false,
          });
      latest = await webClient(import.meta.env).authorizedRequest<CircuitWorkspace>(
        "/circuits/workspace",
      );
      r = latest.circuits.find((x) => x.id === record.id);
      if (!r) throw Error("أعد تحميل الملفات.");
      if (team !== r.teamShared || (team && projectId !== r.projectId)) {
        if (team && !projectId) throw Error("اختَر فريق المشروع أولًا.");
        await command({
          action: "share",
          id: r.id,
          revision: r.revision,
          enabled: team,
          projectId: projectId || r.projectId,
        });
      }
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذر تحديث النشر.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className={compact ? "circuit-folder-publish" : "tool-btn"}
        disabled={P.busy || record.readOnly}
        title="Publish · إعدادات النشر"
        onClick={() => setOpen(true)}
      >
        <Upload size={compact ? 14 : 16} />
        {compact && (published || record.teamShared) ? "إدارة النشر" : "Publish"}
      </button>
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!busy) setOpen(v);
        }}
      >
        <DialogContent className="circuit-publish-dialog" dir="rtl">
          <DialogHeader>
            <DialogTitle>Publish · نشر الدارة</DialogTitle>
            <DialogDescription>
              اختَر الطلاب أو فريقك أو الاثنين. إلغاء الاختيار يوقف المشاركة، بدون حذف الدارة أو
              نسخها.
            </DialogDescription>
          </DialogHeader>
          <label className="circuit-publish-choice">
            <input
              type="checkbox"
              checked={students}
              disabled={busy}
              onChange={(e) => setStudents(e.target.checked)}
            />
            <span>
              <strong>الطلاب · Students</strong>
              <small>نسخة محفوظة للعرض فقط في مكتبة الدارات.</small>
            </span>
            <i className="publish-red" />
          </label>
          <label className="circuit-publish-choice">
            <input
              type="checkbox"
              checked={team}
              disabled={busy}
              onChange={(e) => setTeam(e.target.checked)}
            />
            <span>
              <strong>الفريق · Team</strong>
              <small>أعضاء فريق المشروع وفق صلاحيات الفريق الحالية.</small>
            </span>
            <i className="publish-blue" />
          </label>
          {team && (
            <label>
              فريق المشروع
              <select
                aria-label="Publish team project"
                value={projectId}
                disabled={busy}
                onChange={(e) => setProjectId(e.target.value)}
              >
                <option value="">اختَر المشروع</option>
                {workspace?.projects
                  .filter((p) => !["COMPLETED", "ARCHIVED"].includes(p.status))
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {p.termName}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {P.dirty && (
            <div role="status">
              <p>في تعديلات غير محفوظة. احفظها أولًا، وبعدها احفظ إعدادات النشر.</p>
              <button
                type="button"
                className="tool-btn"
                disabled={busy || P.busy}
                onClick={async () => {
                  if (await P.save()) setError("");
                }}
              >
                حفظ تعديلات الدارة · Save circuit
              </button>
            </div>
          )}
          {error && <p role="alert">{error}</p>}
          <button
            type="button"
            className="circuit-primary"
            disabled={busy || P.busy}
            onClick={() => void apply()}
          >
            {busy ? "جارٍ الحفظ…" : "حفظ إعدادات النشر"}
          </button>
        </DialogContent>
      </Dialog>
    </>
  );
}
