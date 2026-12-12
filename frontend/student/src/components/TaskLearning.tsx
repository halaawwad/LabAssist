import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { webClient } from "../../../../shared/auth/web-session";
import {
  aiUnavailable,
  learningError,
  learningLessonsApi,
  lessonSectionLabels,
  topicKindLabels,
} from "../../../../shared/learning-hub/client";
import type {
  LearningLesson,
  LearningLessonState,
  LearningLessonSummary,
  LearningTaskTopics,
} from "../../../../shared/contracts/learning-hub";

const useLessonsApi = (workspaceId: string) =>
  useMemo(
    () =>
      learningLessonsApi(
        (path, method, body) => webClient(import.meta.env).authorizedRequest(path, method, body),
        workspaceId,
      ),
    [workspaceId],
  );

/**
 * Optional learning before a task: pick topics to open as shared lessons, or skip and start.
 * Neither choice completes the task; completion stays a separate, self-reported action.
 */
export function TaskLearning({
  workspaceId,
  taskId,
  canStart,
  archived,
  ar,
  onStart,
}: {
  workspaceId: string;
  taskId: string;
  canStart: boolean;
  archived: boolean;
  ar: boolean;
  onStart: () => void;
}) {
  const t = (en: string, arText: string) => (ar ? arText : en);
  const api = useLessonsApi(workspaceId);
  const [open, setOpen] = useState(false);
  const [topics, setTopics] = useState<LearningTaskTopics | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [lessons, setLessons] = useState<Record<string, LearningLessonState>>({});
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const load = async () => {
    setOpen(true);
    if (topics) return;
    setError("");
    try {
      setTopics(await api.topics(taskId));
    } catch (e) {
      setError(learningError(e, ar));
    }
  };
  /** Opens (or generates once) a lesson; a lesson another member is generating is polled until ready. */
  const openLesson = async (key: string) => {
    let state = await api.open(taskId, key);
    for (let i = 0; state.status === "GENERATING" && i < 60 && alive.current; i++) {
      setLessons((all) => ({ ...all, [key]: state }));
      await new Promise((r) => setTimeout(r, 3000));
      state = await api.lesson(key);
    }
    if (alive.current) setLessons((all) => ({ ...all, [key]: state }));
  };
  const openSelected = async () => {
    setLoading(true);
    setError("");
    try {
      for (const key of selected) await openLesson(key);
      setTopics(await api.topics(taskId));
    } catch (e) {
      setError(learningError(e, ar));
    } finally {
      if (alive.current) setLoading(false);
    }
  };

  if (!open)
    return (
      <Button size="sm" variant="ghost" onClick={() => void load()}>
        <BookOpen size={14} /> {t("Learn before this task", "تعلّم قبل هذه المهمة")}
      </Button>
    );
  return (
    <div
      className="space-y-2 rounded-xl border p-3"
      aria-label={t("Learning topics", "مواضيع التعلم")}
    >
      <p className="text-xs text-muted-foreground">
        {t(
          "Optional: choose topics to study, or skip and start the task.",
          "اختياري: اختر مواضيع لدراستها، أو تخطَّ وابدأ المهمة.",
        )}
      </p>
      {!topics && !error && <p className="text-xs">{t("Loading…", "جارٍ التحميل…")}</p>}
      {topics?.topics.map((topic) => {
        const ready = topic.lesson === "READY";
        return (
          <label key={topic.key} className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={selected.includes(topic.key)}
              onChange={(e) =>
                setSelected((all) =>
                  e.target.checked ? [...all, topic.key] : all.filter((k) => k !== topic.key),
                )
              }
            />
            <span>
              {(ar && topic.titleAr) || topic.title}{" "}
              <span className="text-xs text-muted-foreground">
                · {topicKindLabels[topic.kind][ar ? 1 : 0]}
                {ready ? ` · ${t("saved", "محفوظ")}` : ""}
              </span>
            </span>
          </label>
        );
      })}
      {topics && !topics.ai.available && (
        <p className="text-xs text-muted-foreground">
          {aiUnavailable(topics.ai.reason, ar)}{" "}
          {t("Saved lessons still open.", "الدروس المحفوظة ما زالت متاحة.")}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={!selected.length || loading}
          onClick={() => void openSelected()}
        >
          <BookOpen size={14} />{" "}
          {loading
            ? t("Preparing lessons…", "جارٍ تجهيز الدروس…")
            : t("Open selected", "افتح المحدد")}
        </Button>
        {canStart && !archived && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setOpen(false);
              onStart();
            }}
          >
            <Play size={14} /> {t("Skip & start task", "تخطَّ وابدأ المهمة")}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          {t("Close", "إغلاق")}
        </Button>
      </div>
      {Object.values(lessons).map((state) =>
        state.lesson ? (
          <LessonView key={state.topicKey} lesson={state.lesson} ar={ar} />
        ) : (
          <p key={state.topicKey} className="text-xs" role="status">
            {state.status === "GENERATING"
              ? t("Another member is preparing this lesson…", "يقوم عضو آخر بتجهيز هذا الدرس…")
              : t("The lesson could not be prepared. Try again.", "تعذّر تجهيز الدرس. حاول مجددًا.")}
          </p>
        ),
      )}
    </div>
  );
}

export function LessonView({ lesson, ar }: { lesson: LearningLesson; ar: boolean }) {
  const t = (en: string, arText: string) => (ar ? arText : en);
  return (
    <article className="glass-inset space-y-2 rounded-2xl p-3.5" aria-label={lesson.title}>
      <h3 className="text-sm font-semibold" dir="auto">
        {lesson.title}
      </h3>
      {lesson.content.overview && (
        <p className="text-sm" dir="auto">
          {lesson.content.overview}
        </p>
      )}
      {lesson.content.sections.map((s, i) => (
        <section key={i} className="space-y-1">
          <p className="text-xs text-muted-foreground">{lessonSectionLabels[s.kind][ar ? 1 : 0]}</p>
          <strong className="text-sm" dir="auto">
            {s.heading}
          </strong>
          <p className="whitespace-pre-line text-sm" dir="auto">
            {s.body}
          </p>
          {s.code && (
            <pre className="overflow-x-auto rounded-md border bg-background p-2 text-xs" dir="ltr">
              <code>{s.code}</code>
            </pre>
          )}
          {s.sourceRefs.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {s.sourceRefs.map((r) => `[${r}]`).join(" ")}
            </p>
          )}
        </section>
      ))}
      {lesson.content.keyPoints.length > 0 && (
        <ul className="list-disc ps-5 text-sm" dir="auto">
          {lesson.content.keyPoints.map((k) => (
            <li key={k}>{k}</li>
          ))}
        </ul>
      )}
      <div className="text-xs text-muted-foreground">
        <strong>{t("Sources", "المصادر")}:</strong>{" "}
        {lesson.sources.length
          ? lesson.sources.map((s) => (
              <span key={s.id} className="me-2">
                [{s.id}]{" "}
                {s.url ? (
                  <a href={s.url} target="_blank" rel="noreferrer" className="underline">
                    {s.title}
                  </a>
                ) : (
                  s.title
                )}
              </span>
            ))
          : t(
              "No stored source was cited; verify values in the datasheet.",
              "لم يُستشهد بمصدر مخزّن؛ تحقّق من القيم في ورقة البيانات.",
            )}
      </div>
      <p className="text-xs text-muted-foreground">
        {t("Prepared for the team", "جُهّز للفريق")} · {lesson.generatedAt.slice(0, 10)} ·{" "}
        {lesson.requestedBy.fullName}
      </p>
    </article>
  );
}

/** Stored team lessons, revisitable at any time without AI. */
export function LessonLibrary({ workspaceId, ar }: { workspaceId: string; ar: boolean }) {
  const t = (en: string, arText: string) => (ar ? arText : en);
  const api = useLessonsApi(workspaceId);
  const [items, setItems] = useState<LearningLessonSummary[] | null>(null);
  const [shown, setShown] = useState<LearningLesson | null>(null);
  const [error, setError] = useState("");
  return (
    <details
      className="insight-paper space-y-2"
      onToggle={(e) => {
        if ((e.target as HTMLDetailsElement).open && !items)
          api.library().then(setItems, (err) => setError(learningError(err, ar)));
      }}
    >
      <summary className="cursor-pointer font-semibold">
        {t("Saved lessons", "الدروس المحفوظة")}
      </summary>
      {error && (
        <p role="alert" className="text-xs">
          {error}
        </p>
      )}
      {items && !items.length && (
        <p className="text-sm text-muted-foreground">
          {t(
            "No lessons yet. Open topics from any task.",
            "لا توجد دروس بعد. افتح مواضيع من أي مهمة.",
          )}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {items?.map((item) => (
          <Button
            key={item.topicKey}
            size="sm"
            variant="ghost"
            onClick={() =>
              api.lesson(item.topicKey).then(
                (state) => setShown(state.lesson),
                (err) => setError(learningError(err, ar)),
              )
            }
          >
            {item.title}
          </Button>
        ))}
      </div>
      {shown && <LessonView lesson={shown} ar={ar} />}
    </details>
  );
}
