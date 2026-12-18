import { useEffect, useState } from "react";
import { apiMode, webClient } from "../../../../shared/auth/web-session";
import { useI18n } from "../i18n/i18nContext";
import { PageHeader } from "./PageHeader";
import { AnnouncementAction } from "./AnnouncementAction";
import { useWorkshopNotifications } from "../hooks/useWorkshopNotifications";
export function LiveWorkshopNotices() {
  const { t, language, formatDate } = useI18n();
  const [rows, setRows] = useState<
      {
        id: string;
        title: string;
        body: string;
        priority: string;
        termName: string;
        recipientCount: number;
        createdAt: string;
      }[]
    >([]),
    [error, setError] = useState(false),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    const refresh = () =>
      webClient(import.meta.env)
        .authorizedRequest<typeof rows>("/workshop-activity/notices")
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
    window.addEventListener("workshop-announcements-changed", refresh);
    return () => {
      active = false;
      window.removeEventListener("workshop-announcements-changed", refresh);
    };
  }, [attempt]);
  return (
    <div className="page" dir={language === "ar" ? "rtl" : "ltr"}>
      <PageHeader title={t("notices.title")} subtitle={t("notices.subtitle")} />
      <div className="page-toolbar is-end">
        <AnnouncementAction />
      </div>
      <section className="panel scroll-panel">
        {error ? (
          <p role="alert">
            {language === "ar" ? "تعذر تحميل الإعلانات." : "Could not load announcements."}
            <button onClick={() => setAttempt((v) => v + 1)}>↻</button>
          </p>
        ) : (
          <ul className="feed">
            {rows.map((r) => (
              <li className="feed-item" key={r.id}>
                <div className="feed-text">
                  <strong>{r.title}</strong>
                  <p>{r.body}</p>
                  <small>
                    {r.termName} · {r.priority} · {r.recipientCount}{" "}
                    {language === "ar" ? "مستلم" : "recipients"} · {formatDate(r.createdAt)}
                  </small>
                </div>
              </li>
            ))}
          </ul>
        )}
        {!error && !rows.length && <p>{t("notices.empty")}</p>}
      </section>
    </div>
  );
}
export function LiveWorkshopNotifications() {
  const { t, language, formatDate } = useI18n(),
    { rows, error, reload, unread } = useWorkshopNotifications();
  const [actionError, setActionError] = useState(false);
  const mark = async (id?: string) => {
    setActionError(false);
    await webClient(import.meta.env).authorizedRequest(
      id ? `/notifications/${id}/read` : "/notifications/read-all",
      "POST",
    );
    window.dispatchEvent(new Event("workshop-notifications-changed"));
    await reload();
  };
  return (
    <div className="page" dir={language === "ar" ? "rtl" : "ltr"}>
      <PageHeader title={t("notifications.title")} subtitle={t("notifications.subtitle")} />
      {actionError && (
        <p role="alert">
          {language === "ar"
            ? "تعذر حفظ حالة القراءة؛ حاول مجددًا."
            : "Could not save read status; retry."}
        </p>
      )}
      <div className="page-toolbar is-end">
        <button
          className="btn btn-ghost"
          disabled={!unread}
          onClick={() => void mark().catch(() => setActionError(true))}
        >
          {t("notifications.markAll")}
        </button>
      </div>
      <section className="panel scroll-panel">
        {error ? (
          <p role="alert">
            {language === "ar" ? "تعذر تحميل الإشعارات." : "Could not load notifications."}
            <button onClick={() => void reload()}>↻</button>
          </p>
        ) : (
          <ul className="feed">
            {rows.map((r) => (
              <li className={`feed-item ${r.readAt ? "" : "is-unread"}`} key={r.id}>
                <button
                  className="feed-text"
                  onClick={() => void mark(r.id).catch(() => setActionError(true))}
                >
                  <strong>{r.title || r.kind}</strong>
                  <span>{r.body}</span>
                  <time>{formatDate(r.createdAt)}</time>
                </button>
              </li>
            ))}
          </ul>
        )}
        {!error && !rows.length && <p>{t("notifications.empty")}</p>}
      </section>
    </div>
  );
}
export const workshopLiveMode = () => apiMode(import.meta.env);
