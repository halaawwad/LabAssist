import { useEffect, useRef, useState, type FormEvent } from "react";
import { webClient } from "../../../../shared/auth/web-session";
import { useI18n } from "../i18n/i18nContext";
import { PageHeader } from "./PageHeader";
import { Modal } from "./Modal";
import { observationTypes, type ObservationType } from "../data/activity";
type Group = {
  id: string;
  name: string;
  termName: string;
  supervisors: { id: string; name: string }[];
};
type Observation = {
  id: string;
  projectName: string;
  termName: string;
  type: string;
  note: string;
  createdAt: string;
  supervisors: { id: string; name: string; readAt: string | null }[];
};
export function LiveObservationDialog({
  onClose,
  teamId = "",
  observationType = "general",
}: {
  onClose: () => void;
  teamId?: string;
  observationType?: ObservationType;
}) {
  const { t, language } = useI18n(),
    ar = language === "ar",
    tr = (en: string, arabic: string) => (ar ? arabic : en);
  const [groups, setGroups] = useState<Group[]>([]),
    [project, setProject] = useState(teamId),
    [type, setType] = useState(observationType),
    [note, setNote] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const request = useRef("");
  useEffect(() => {
    let active = true;
    Promise.all([
      webClient(import.meta.env).authorizedRequest<Group[]>("/workshop-activity/groups"),
      webClient(import.meta.env).authorizedRequest<{ id: string }>("/workshop-activity/request-id"),
    ])
      .then(([g, r]) => {
        if (active) {
          setGroups(g);
          request.current = r.id;
        }
      })
      .catch(() => {
        if (active) setError(tr("Could not load current groups.", "تعذر تحميل المجموعات الحالية."));
      });
    return () => {
      active = false;
    };
  }, []);
  const group = groups.find((g) => g.id === project);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await webClient(import.meta.env).authorizedRequest(
        "/workshop-activity/observations",
        "POST",
        { requestId: request.current, projectId: project, type, note },
      );
      window.dispatchEvent(new Event("workshop-observations-changed"));
      onClose();
    } catch {
      setError(
        tr(
          "Could not send the observation. Your text is preserved; retry.",
          "تعذر إرسال الملاحظة. النص محفوظ؛ حاول مجددًا.",
        ),
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={t("report.dialogTitle")}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button
            form="live-workshop-observation"
            type="submit"
            className="btn btn-primary"
            disabled={busy || !request.current || !group?.supervisors.length || !note.trim()}
          >
            {t("report.send")}
          </button>
        </>
      }
    >
      <form id="live-workshop-observation" className="form-stack" onSubmit={submit}>
        {error && <p role="alert">{error}</p>}
        <p>{t("report.disclaimer")}</p>
        <label className="field">
          {t("report.project")}
          <select className="input" value={project} onChange={(e) => setProject(e.target.value)}>
            <option value="">{t("report.chooseTeam")}</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} · {g.termName}
              </option>
            ))}
          </select>
        </label>
        <p>
          {t("report.supervisor")}:{" "}
          {group?.supervisors.map((s) => s.name).join("، ") || t("report.supervisorHint")}
        </p>
        <label className="field">
          {t("report.type")}
          <select
            className="input"
            value={type}
            onChange={(e) => setType(e.target.value as ObservationType)}
          >
            {observationTypes.map((v) => (
              <option key={v} value={v}>
                {t(`report.types.${v}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          {t("report.note")}
          <textarea
            className="input textarea"
            rows={4}
            maxLength={2000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            required
          />
        </label>
      </form>
    </Modal>
  );
}
export function LiveSupervisorNotes() {
  const { t, language, formatDate } = useI18n(),
    ar = language === "ar";
  const [rows, setRows] = useState<Observation[]>([]),
    [error, setError] = useState(false),
    [open, setOpen] = useState(false),
    [filter, setFilter] = useState("all"),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    const refresh = () =>
      webClient(import.meta.env)
        .authorizedRequest<Observation[]>("/workshop-activity/observations")
        .then((r) => {
          if (active) {
            setRows(r);
            setError(false);
          }
        })
        .catch(() => {
          if (active) setError(true);
        });
    void refresh();
    window.addEventListener("workshop-observations-changed", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.removeEventListener("workshop-observations-changed", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [attempt]);
  const visible = rows.filter(
    (r) =>
      filter === "all" ||
      (filter === "seen"
        ? !r.supervisors.some((s) => !s.readAt)
        : r.supervisors.some((s) => !s.readAt)),
  );
  return (
    <div className="page" dir={ar ? "rtl" : "ltr"}>
      <PageHeader title={t("notes.title")} subtitle={t("notes.subtitle")} />
      <div className="page-toolbar">
        <select
          className="input"
          aria-label={ar ? "حالة الملاحظة" : "Observation status"}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="all">{t("notes.all")}</option>
          <option value="sent">{t("notes.statuses.sent")}</option>
          <option value="seen">{t("notes.statuses.seen")}</option>
        </select>
        <button className="btn btn-primary" onClick={() => setOpen(true)}>
          {t("notes.newObservation")}
        </button>
      </div>
      {error ? (
        <p role="alert">
          {ar ? "تعذر تحميل الملاحظات." : "Could not load observations."}
          <button onClick={() => setAttempt((v) => v + 1)}>
            {ar ? "إعادة المحاولة" : "Retry"}
          </button>
        </p>
      ) : (
        <section className="panel scroll-panel">
          <ul className="note-list">
            {visible.map((r) => (
              <li className="note-card" key={r.id}>
                <header>
                  <span className="tag">
                    {observationTypes.includes(r.type as ObservationType)
                      ? t(`report.types.${r.type as ObservationType}`)
                      : r.type}
                  </span>
                  <span>
                    {t(`notes.statuses.${r.supervisors.some((s) => !s.readAt) ? "sent" : "seen"}`)}
                  </span>
                </header>
                <p>
                  <strong>{r.projectName}</strong> · {r.termName}
                </p>
                <p>{r.note}</p>
                <footer>
                  {r.supervisors.map((s) => s.name).join("، ")} · {formatDate(r.createdAt)}
                </footer>
              </li>
            ))}
          </ul>
          {!visible.length && <p>{t("notes.empty")}</p>}
        </section>
      )}
      {open && <LiveObservationDialog onClose={() => setOpen(false)} />}
    </div>
  );
}
