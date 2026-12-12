import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, BookOpen, Box, MessageCircle, Play, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CATALOG_MAP } from "@/lib/lab/catalog";
import { webClient } from "../../../../shared/auth/web-session";
import {
  aiUnavailable,
  learningError,
  learningLessonsApi,
  lessonSectionLabels,
  topicKindLabels,
} from "../../../../shared/learning-hub/client";
import {
  evidenceLabel,
  hasRichContent,
  lessonBlockLabels as L,
  isRtlLesson,
  resolveSources,
  topicActionLabel,
  type LessonRouteContext,
} from "../../../../shared/learning-hub/lesson-view";
import type {
  LearningLesson,
  LearningLessonState,
  LearningLessonSummary,
  LearningTaskTopics,
  LessonCheck,
} from "../../../../shared/contracts/learning-hub";
import { LessonDiagramView } from "./LessonDiagram";
import { SourceLinks } from "./LearningSources";

const useLessonsApi = (workspaceId: string) =>
  useMemo(
    () =>
      learningLessonsApi(
        (path, method, body) => webClient(import.meta.env).authorizedRequest(path, method, body),
        workspaceId,
      ),
    [workspaceId],
  );
const POLL_MS = 3000;
const POLLS = 60;

/**
 * Optional learning inside a task: compact topic cards that open the dedicated lesson screen.
 * Opening or skipping never completes the task; completion stays a separate, self-reported action.
 */
export function TaskLearning({
  workspaceId,
  taskId,
  week,
  canStart,
  archived,
  ar,
  onStart,
  onOpen,
}: {
  workspaceId: string;
  taskId: string;
  week: number;
  canStart: boolean;
  archived: boolean;
  ar: boolean;
  onStart: () => void;
  onOpen: (context: LessonRouteContext) => void;
}) {
  const t = (en: string, arText: string) => (ar ? arText : en);
  const api = useLessonsApi(workspaceId);
  const [topics, setTopics] = useState<LearningTaskTopics | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    api.topics(taskId).then(
      (value) => alive && setTopics(value),
      (e) => alive && setError(learningError(e, ar)),
    );
    return () => {
      alive = false;
    };
  }, [api, taskId, ar]);

  return (
    <div className="space-y-2" aria-label={t("Learning topics", "مواضيع التعلم")}>
      <p className="text-xs text-muted-foreground">
        <BookOpen size={12} className="me-1 inline" />
        {t("Optional learning for this task", "تعلم اختياري لهذه المهمة")}
      </p>
      {!topics && !error && <p className="text-xs">{t("Loading…", "جارٍ التحميل…")}</p>}
      {error && (
        <p role="alert" className="text-xs">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {topics?.topics.map((topic) => {
          const stored = topic.lesson === "READY" || topic.lesson === "GENERATING";
          const blocked = !stored && (archived || !topics.ai.available);
          return (
            <div
              key={topic.key}
              className={`glass-inset flex max-w-[16rem] flex-col gap-2 rounded-xl border px-3 py-2 text-start text-sm transition ${blocked ? "opacity-50" : "hover:border-[#526443]"}`}
            >
              <span className="block font-medium" dir="auto">
                {(ar && topic.titleAr) || topic.title}
              </span>
              <span className="text-xs text-muted-foreground">
                {topicKindLabels[topic.kind][ar ? 1 : 0]} ·{" "}
                {topic.lesson === "READY"
                  ? t("Saved lesson", "درس محفوظ")
                  : topic.lesson === "GENERATING"
                    ? t("Being prepared", "قيد التجهيز")
                    : t("Not prepared yet", "لم يُجهّز بعد")}
              </span>
              <Button
                size="sm"
                className="self-start"
                disabled={blocked}
                aria-label={`${topicActionLabel(topic.lesson, ar)}: ${(ar && topic.titleAr) || topic.title}`}
                onClick={() => onOpen({ topicKey: topic.key, taskId, week })}
              >
                <BookOpen size={14} /> {topicActionLabel(topic.lesson, ar)}
              </Button>
            </div>
          );
        })}
      </div>
      {topics && !topics.ai.available && (
        <p className="text-xs text-muted-foreground">
          {aiUnavailable(topics.ai.reason, ar)}{" "}
          {t("Saved lessons still open.", "الدروس المحفوظة ما زالت متاحة.")}
        </p>
      )}
      {canStart && !archived && (
        <Button size="sm" variant="ghost" onClick={onStart}>
          <Play size={14} /> {t("Start task", "ابدأ المهمة")}
        </Button>
      )}
    </div>
  );
}

/**
 * Dedicated lesson screen. A stored lesson opens with no AI call; a topic without a lesson is generated once
 * (the server deduplicates concurrent requests and shares the result with the team); a failed lesson is
 * retried only when the student asks.
 */
export function LessonScreen({
  workspaceId,
  context,
  archived,
  ar,
  onBack,
  onAskMentor,
}: {
  workspaceId: string;
  context: LessonRouteContext;
  archived: boolean;
  ar: boolean;
  onBack: () => void;
  onAskMentor: (input: { taskId?: string; title: string }) => void;
}) {
  const t = (en: string, arText: string) => (ar ? arText : en);
  const api = useLessonsApi(workspaceId);
  const [state, setState] = useState<LearningLessonState | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const poll = async (first: LearningLessonState) => {
    let current = first;
    for (let i = 0; current.status === "GENERATING" && i < POLLS && alive.current; i++) {
      setState(current);
      await new Promise((r) => setTimeout(r, POLL_MS));
      current = await api.lesson(context.topicKey);
    }
    if (alive.current) setState(current);
  };
  const generate = async () => {
    if (!context.taskId) return;
    setBusy(true);
    setError("");
    try {
      await poll(await api.open(context.taskId, context.topicKey));
    } catch (e) {
      if (alive.current) setError(learningError(e, ar));
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  // The parent keys this screen by topic, so each lesson starts from a fresh state.
  useEffect(() => {
    void (async () => {
      let first: LearningLessonState;
      try {
        first = await api.lesson(context.topicKey);
      } catch (e) {
        if ((e as { status?: number })?.status !== 404) {
          if (alive.current) setError(learningError(e, ar));
          return;
        }
        first = { topicKey: context.topicKey, status: "NONE", lesson: null, errorCode: null };
      }
      if (!alive.current) return;
      if (first.status === "NONE" && context.taskId && !archived) await generate();
      else await poll(first);
    })().catch((e) => alive.current && setError(learningError(e, ar)));
    // The topic and task identify the screen; reopening it never regenerates a stored lesson.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [context.topicKey, context.taskId]);

  const lesson = state?.lesson ?? null;
  return (
    <div className="space-y-3">
      <section className="insight-paper flex flex-wrap items-center justify-between gap-2">
        <Button size="sm" variant="ghost" onClick={onBack}>
          <ArrowLeft size={14} className="rtl:rotate-180" /> {L.back[ar ? 1 : 0]}
        </Button>
        <p className="text-xs text-muted-foreground">{L.optional[ar ? 1 : 0]}</p>
      </section>
      {error && (
        <section className="insight-paper" role="alert">
          <p className="text-sm">{error}</p>
        </section>
      )}
      {!lesson && !error && (
        <section className="insight-paper" role="status">
          {!state || busy || state.status === "GENERATING" ? (
            <p className="text-sm">
              {state?.status === "GENERATING" && !busy
                ? t("Another member is preparing this lesson…", "يقوم عضو آخر بتجهيز هذا الدرس…")
                : state
                  ? t("Preparing this lesson for your team…", "جارٍ تجهيز هذا الدرس لفريقك…")
                  : t("Loading…", "جارٍ التحميل…")}
            </p>
          ) : (
            <div className="space-y-2">
              <p className="text-sm">
                {state.status === "FAILED"
                  ? t("The lesson could not be prepared.", "تعذّر تجهيز الدرس.")
                  : t("This lesson has not been prepared yet.", "لم يُجهّز هذا الدرس بعد.")}
              </p>
              {context.taskId && !archived && (
                <Button size="sm" disabled={busy} onClick={() => void generate()}>
                  <RotateCcw size={14} /> {t("Try again", "حاول مجددًا")}
                </Button>
              )}
            </div>
          )}
        </section>
      )}
      {lesson && (
        <LessonView
          lesson={lesson}
          ar={ar}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  onAskMentor({
                    ...(context.taskId ? { taskId: context.taskId } : {}),
                    title: lesson.title,
                  })
                }
              >
                <MessageCircle size={14} /> {L.askMentor[ar ? 1 : 0]}
              </Button>
              {(lesson.content.parts ?? [])
                .filter((p) => CATALOG_MAP[p.key])
                .slice(0, 2)
                .map((p) => (
                  <Button key={p.key} size="sm" variant="ghost" asChild>
                    <Link to="/lab" search={{ add: p.key }}>
                      <Box size={14} /> {L.openLab[ar ? 1 : 0]}: {p.name}
                    </Link>
                  </Button>
                ))}
            </div>
          }
        />
      )}
    </div>
  );
}

function Check({ check, ar }: { check: LessonCheck; ar: boolean }) {
  const [picked, setPicked] = useState<number | null>(null);
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium" dir="auto">
        {check.question}
      </legend>
      {check.options.map((o, i) => (
        <label key={i} className="flex items-start gap-2 text-sm" dir="auto">
          <input
            type="radio"
            className="mt-1"
            checked={picked === i}
            onChange={() => setPicked(i)}
          />
          {o}
        </label>
      ))}
      {picked !== null && (
        <p className="text-xs" role="status" dir="auto">
          <strong>{(picked === check.answer ? L.correct : L.incorrect)[ar ? 1 : 0]}.</strong>{" "}
          {check.explanation}
        </p>
      )}
    </fieldset>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

export function LessonView({
  lesson,
  ar,
  actions,
}: {
  lesson: LearningLesson;
  ar: boolean;
  actions?: ReactNode;
}) {
  const t = (en: string, arText: string) => (ar ? arText : en);
  const c = lesson.content;
  const pick = (pair: readonly [string, string]) => pair[ar ? 1 : 0];
  const [ticked, setTicked] = useState<number[]>([]);
  const resources = resolveSources(c.resources ?? [], lesson.sources);
  return (
    <article
      className="insight-paper space-y-4"
      aria-label={lesson.title}
      dir={isRtlLesson(c) ? "rtl" : undefined}
    >
      <header className="space-y-1">
        <h2 dir="auto">{lesson.title}</h2>
        {c.topicKind && (
          <p className="text-xs text-muted-foreground">
            {topicKindLabels[c.topicKind][ar ? 1 : 0]}
          </p>
        )}
        {c.overview && (
          <p className="text-sm" dir="auto">
            {c.overview}
          </p>
        )}
        {actions}
      </header>
      {!hasRichContent(c) && <p className="text-xs text-muted-foreground">{pick(L.legacy)}</p>}
      {!!c.diagrams?.length && (
        <Block title={pick(L.diagrams)}>
          {c.diagrams.map((d, i) => (
            <LessonDiagramView key={i} diagram={d} ar={ar} />
          ))}
        </Block>
      )}
      {c.sections.map((s, i) => (
        <section key={i} className="space-y-1">
          <p className="text-xs text-muted-foreground">{lessonSectionLabels[s.kind][ar ? 1 : 0]}</p>
          <h3 className="text-sm font-semibold" dir="auto">
            {s.heading}
          </h3>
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
              {pick(L.sources)}:{" "}
              <SourceLinks sources={resolveSources(s.sourceRefs, lesson.sources)} ar={ar} />
            </p>
          )}
        </section>
      ))}
      {!!c.pins?.length && (
        <Block title={pick(L.pins)}>
          <table className="w-full text-start text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="text-start">{pick(L.pin)}</th>
                <th className="text-start">{pick(L.function)}</th>
              </tr>
            </thead>
            <tbody>
              {c.pins.map((p, i) => (
                <tr key={i} className="border-t">
                  <td className="py-1 font-mono text-xs" dir="ltr">
                    {p.pin}
                  </td>
                  <td className="py-1" dir="auto">
                    {p.function}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Block>
      )}
      {c.wiring && (
        <Block title={pick(L.wiring)}>
          <p className="text-xs text-muted-foreground" data-evidence={c.wiring.evidence}>
            {evidenceLabel("table", c.wiring.evidence, ar)}
          </p>
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="text-start">{pick(L.from)}</th>
                <th className="text-start">{pick(L.to)}</th>
                <th className="text-start">{pick(L.wire)}</th>
                <th className="text-start">{pick(L.note)}</th>
              </tr>
            </thead>
            <tbody>
              {c.wiring.rows.map((r, i) => (
                <tr key={i} className="border-t">
                  <td className="py-1" dir="auto">
                    {r.from}
                  </td>
                  <td className="py-1" dir="auto">
                    {r.to}
                  </td>
                  <td className="py-1">{r.wire ?? "—"}</td>
                  <td className="py-1 text-xs" dir="auto">
                    {r.note}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Block>
      )}
      {!!c.steps?.length && (
        <Block title={pick(L.steps)}>
          <ol className="list-decimal space-y-1 ps-5 text-sm" dir="auto">
            {c.steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
        </Block>
      )}
      {c.testCode && (
        <Block title={pick(L.testCode)}>
          <pre className="overflow-x-auto rounded-md border bg-background p-2 text-xs" dir="ltr">
            <code>{c.testCode.code}</code>
          </pre>
          {c.testCode.expectedOutput && (
            <>
              <p className="text-xs text-muted-foreground">{pick(L.expected)}</p>
              <pre
                className="overflow-x-auto rounded-md border bg-background p-2 text-xs"
                dir="ltr"
              >
                {c.testCode.expectedOutput}
              </pre>
            </>
          )}
        </Block>
      )}
      {!!c.mistakes?.length && (
        <Block title={pick(L.mistakes)}>
          <ul className="list-disc ps-5 text-sm" dir="auto">
            {c.mistakes.map((m, i) => (
              <li key={i}>{m}</li>
            ))}
          </ul>
        </Block>
      )}
      {!!c.safety?.length && (
        <Block title={pick(L.safety)}>
          <ul className="list-disc ps-5 text-sm" dir="auto" role="note">
            {c.safety.map((m, i) => (
              <li key={i}>{m}</li>
            ))}
          </ul>
        </Block>
      )}
      {c.keyPoints.length > 0 && (
        <Block title={pick(L.keyPoints)}>
          <ul className="list-disc ps-5 text-sm" dir="auto">
            {c.keyPoints.map((k, i) => (
              <li key={i}>{k}</li>
            ))}
          </ul>
        </Block>
      )}
      {!!c.checklist?.length && (
        <Block title={pick(L.checklist)}>
          {c.checklist.map((item, i) => (
            <label key={i} className="flex items-start gap-2 text-sm" dir="auto">
              <input
                type="checkbox"
                className="mt-1"
                checked={ticked.includes(i)}
                onChange={(e) =>
                  setTicked((all) => (e.target.checked ? [...all, i] : all.filter((x) => x !== i)))
                }
              />
              {item}
            </label>
          ))}
        </Block>
      )}
      {!!c.checks?.length && (
        <Block title={pick(L.checks)}>
          {c.checks.map((check, i) => (
            <Check key={i} check={check} ar={ar} />
          ))}
        </Block>
      )}
      {resources.length > 0 && (
        <Block title={pick(L.resources)}>
          <p className="text-sm">
            <SourceLinks sources={resources} ar={ar} />
          </p>
        </Block>
      )}
      <div className="text-xs text-muted-foreground">
        <strong>{pick(L.sources)}:</strong>{" "}
        {lesson.sources.length ? (
          <SourceLinks sources={lesson.sources} ar={ar} />
        ) : (
          pick(L.noSources)
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        {t("Prepared for the team", "جُهّز للفريق")} · {lesson.generatedAt.slice(0, 10)} ·{" "}
        {lesson.requestedBy.fullName}
      </p>
    </article>
  );
}

/** Stored team lessons, revisitable at any time without AI; each opens the dedicated lesson screen. */
export function LessonLibrary({
  workspaceId,
  ar,
  onOpen,
}: {
  workspaceId: string;
  ar: boolean;
  onOpen: (context: LessonRouteContext) => void;
}) {
  const t = (en: string, arText: string) => (ar ? arText : en);
  const api = useLessonsApi(workspaceId);
  const [items, setItems] = useState<LearningLessonSummary[] | null>(null);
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
            onClick={() => onOpen({ topicKey: item.topicKey })}
          >
            {item.title}
          </Button>
        ))}
      </div>
    </details>
  );
}
