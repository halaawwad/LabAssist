import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Linking, View } from "react-native";
import { AppText, Button } from "@/components";
import { TouchTarget as Pressable } from "@/components/TouchTarget";
import { Panel, kit, useCopy } from "@/components/MobileKit";
import { authClient } from "@/features/auth/client";
import { useLanguage } from "@/i18n";
import { router } from "@/native/router";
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
  isRtlLesson,
  lessonBlockLabels as L,
  resolveSources,
  safeUrl,
  sourceName,
  topicActionLabel,
  type LessonRouteContext,
} from "../../../../shared/learning-hub/lesson-view";
import type {
  LearningLesson,
  LearningLessonState,
  LearningLessonSummary,
  LearningSource,
  LearningTaskTopics,
  LessonCheck,
} from "../../../../shared/contracts/learning-hub";
import { LessonDiagramNative } from "./LessonDiagramNative";

const useLessonsApi = (workspaceId: string) =>
  useMemo(
    () =>
      learningLessonsApi(
        (path, method, body) => authClient.authorizedRequest(path, method, body),
        workspaceId,
      ),
    [workspaceId],
  );
const POLL_MS = 3000;
const POLLS = 60;
const mono = { fontFamily: "monospace", writingDirection: "ltr", textAlign: "left" } as const;

/** Optional learning inside a task (parity with web): compact topic cards that open the lesson screen. */
export function TaskLearning({
  workspaceId,
  taskId,
  week,
  canStart,
  archived,
  onStart,
  onOpen,
}: {
  workspaceId: string;
  taskId: string;
  week: number;
  canStart: boolean;
  archived: boolean;
  onStart: () => void;
  onOpen: (context: LessonRouteContext) => void;
}) {
  const t = useCopy();
  const ar = useLanguage().language === "ar";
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
    <View style={kit.stack} accessibilityLabel={t("Learning topics", "مواضيع التعلم")}>
      <AppText tone="muted">{t("Optional learning for this task", "تعلم اختياري لهذه المهمة")}</AppText>
      {!topics && !error && <AppText tone="muted">{t("Loading…", "جارٍ التحميل…")}</AppText>}
      {!!error && (
        <AppText tone="danger" accessibilityRole="alert">
          {error}
        </AppText>
      )}
      <View style={kit.wrap}>
        {topics?.topics.map((topic) => {
          const stored = topic.lesson === "READY" || topic.lesson === "GENERATING";
          const blocked = !stored && (archived || !topics.ai.available);
          return (
            <View key={topic.key} style={[kit.badge, { maxWidth: 260, gap: 6, opacity: blocked ? 0.5 : 1 }]}>
              <AppText weight="semibold">{(ar && topic.titleAr) || topic.title}</AppText>
              <AppText tone="muted">
                {topicKindLabels[topic.kind][ar ? 1 : 0]} ·{" "}
                {topic.lesson === "READY"
                  ? t("Saved lesson", "درس محفوظ")
                  : topic.lesson === "GENERATING"
                    ? t("Being prepared", "قيد التجهيز")
                    : t("Not prepared yet", "لم يُجهّز بعد")}
              </AppText>
              <Button
                title={topicActionLabel(topic.lesson, ar)}
                accessibilityLabel={`${topicActionLabel(topic.lesson, ar)}: ${(ar && topic.titleAr) || topic.title}`}
                size="sm"
                variant="soft"
                disabled={blocked}
                onPress={() => onOpen({ topicKey: topic.key, taskId, week })}
              />
            </View>
          );
        })}
      </View>
      {topics && !topics.ai.available && (
        <AppText tone="muted">
          {aiUnavailable(topics.ai.reason, ar)}{" "}
          {t("Saved lessons still open.", "الدروس المحفوظة ما زالت متاحة.")}
        </AppText>
      )}
      {canStart && !archived && (
        <Button title={t("Start task", "ابدأ المهمة")} size="sm" variant="tertiary" onPress={onStart} />
      )}
    </View>
  );
}

/** Dedicated lesson screen (parity with web): stored lessons open without AI; generation happens once. */
export function LessonScreen({
  workspaceId,
  context,
  archived,
  onBack,
  onAskMentor,
}: {
  workspaceId: string;
  context: LessonRouteContext;
  archived: boolean;
  onBack: () => void;
  onAskMentor: (input: { taskId?: string; title: string }) => void;
}) {
  const t = useCopy();
  const ar = useLanguage().language === "ar";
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [context.topicKey, context.taskId]);

  const lesson = state?.lesson ?? null;
  const parts = lesson?.content.parts ?? [];
  return (
    <View style={kit.stack}>
      <View style={kit.wrap}>
        <Button title={L.back[ar ? 1 : 0]} variant="secondary" onPress={onBack} />
      </View>
      <AppText tone="muted">{L.optional[ar ? 1 : 0]}</AppText>
      {!!error && (
        <AppText tone="danger" accessibilityRole="alert">
          {error}
        </AppText>
      )}
      {!lesson && !error && (
        <Panel>
          {!state || busy || state.status === "GENERATING" ? (
            <AppText>
              {state?.status === "GENERATING" && !busy
                ? t("Another member is preparing this lesson…", "يقوم عضو آخر بتجهيز هذا الدرس…")
                : state
                  ? t("Preparing this lesson for your team…", "جارٍ تجهيز هذا الدرس لفريقك…")
                  : t("Loading…", "جارٍ التحميل…")}
            </AppText>
          ) : (
            <>
              <AppText>
                {state.status === "FAILED"
                  ? t("The lesson could not be prepared.", "تعذّر تجهيز الدرس.")
                  : t("This lesson has not been prepared yet.", "لم يُجهّز هذا الدرس بعد.")}
              </AppText>
              {!!context.taskId && !archived && (
                <Button title={t("Try again", "حاول مجددًا")} size="sm" disabled={busy} onPress={() => void generate()} />
              )}
            </>
          )}
        </Panel>
      )}
      {lesson && (
        <LessonView
          lesson={lesson}
          actions={
            <View style={kit.wrap}>
              <Button
                title={L.askMentor[ar ? 1 : 0]}
                size="sm"
                variant="tertiary"
                onPress={() => onAskMentor({ ...(context.taskId ? { taskId: context.taskId } : {}), title: lesson.title })}
              />
              {parts.length > 0 && (
                <Button
                  title={`${L.openLab[ar ? 1 : 0]}: ${parts[0]!.name}`}
                  size="sm"
                  variant="tertiary"
                  onPress={() =>
                    router.push(
                      parts[0]!.key.startsWith("generated-")
                        ? `/native/student/lab?add=${encodeURIComponent(parts[0]!.key)}`
                        : "/native/student/lab",
                    )
                  }
                />
              )}
            </View>
          }
        />
      )}
    </View>
  );
}

/** Readable source names (never raw ids); stored http(s) links open externally. */
export function SourceList({ sources, ar }: { sources: LearningSource[]; ar: boolean }) {
  return (
    <View style={kit.wrap}>
      {sources.map((s) => {
        const url = safeUrl(s.url);
        return url ? (
          <Button key={s.id} title={sourceName(s, ar)} size="sm" variant="tertiary" onPress={() => void Linking.openURL(url)} />
        ) : (
          <AppText key={s.id} tone="muted">
            {sourceName(s, ar)}
          </AppText>
        );
      })}
    </View>
  );
}

function Check({ check, ar }: { check: LessonCheck; ar: boolean }) {
  const [picked, setPicked] = useState<number | null>(null);
  return (
    <View style={{ gap: 6 }}>
      <AppText weight="semibold">{check.question}</AppText>
      {check.options.map((o, i) => (
        <Pressable
          key={i}
          accessibilityRole="radio"
          accessibilityState={{ checked: picked === i }}
          onPress={() => setPicked(i)}
          style={kit.row}
        >
          <AppText>{picked === i ? "◉" : "○"}</AppText>
          <AppText style={{ flex: 1 }}>{o}</AppText>
        </Pressable>
      ))}
      {picked !== null && (
        <AppText tone={picked === check.answer ? "primary" : "danger"}>
          {(picked === check.answer ? L.correct : L.incorrect)[ar ? 1 : 0]}. {check.explanation}
        </AppText>
      )}
    </View>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <AppText weight="semibold">{title}</AppText>
      {children}
    </View>
  );
}

export function LessonView({ lesson, actions }: { lesson: LearningLesson; actions?: ReactNode }) {
  const t = useCopy();
  const ar = useLanguage().language === "ar";
  const pick = (pair: readonly [string, string]) => pair[ar ? 1 : 0];
  const c = lesson.content;
  const [ticked, setTicked] = useState<number[]>([]);
  const resources = resolveSources(c.resources ?? [], lesson.sources);
  // Arabic lessons lay out right-to-left; code blocks and diagrams keep their own left-to-right direction.
  const rtl = isRtlLesson(c);
  return (
    <Panel>
      <View style={[kit.stack, { direction: rtl ? "rtl" : "ltr" }]} accessibilityLabel={lesson.title}>
        <AppText variant="heading">{lesson.title}</AppText>
        {!!c.topicKind && <AppText tone="muted">{topicKindLabels[c.topicKind][ar ? 1 : 0]}</AppText>}
        {!!c.overview && <AppText selectable>{c.overview}</AppText>}
        {actions}
        {!hasRichContent(c) && <AppText tone="muted">{pick(L.legacy)}</AppText>}
        {!!c.diagrams?.length && (
          <Block title={pick(L.diagrams)}>
            {c.diagrams.map((d, i) => (
              <LessonDiagramNative key={i} diagram={d} ar={ar} />
            ))}
          </Block>
        )}
        {c.sections.map((s, i) => (
          <View key={i} style={{ gap: 6 }}>
            <AppText tone="muted">{lessonSectionLabels[s.kind][ar ? 1 : 0]}</AppText>
            <AppText weight="semibold">{s.heading}</AppText>
            <AppText selectable>{s.body}</AppText>
            {!!s.code && (
              <AppText selectable style={mono}>
                {s.code}
              </AppText>
            )}
            {s.sourceRefs.length > 0 && <SourceList sources={resolveSources(s.sourceRefs, lesson.sources)} ar={ar} />}
          </View>
        ))}
        {!!c.pins?.length && (
          <Block title={pick(L.pins)}>
            {c.pins.map((p, i) => (
              <AppText key={i}>
                <AppText style={mono}>{p.pin}</AppText> — {p.function}
              </AppText>
            ))}
          </Block>
        )}
        {!!c.wiring && (
          <Block title={pick(L.wiring)}>
            <AppText tone="muted" testID={`wiring-${c.wiring.evidence}`}>
              {evidenceLabel("table", c.wiring.evidence, ar)}
            </AppText>
            {c.wiring.rows.map((r, i) => (
              <View key={i} style={kit.badge}>
                <AppText>
                  {r.from} → {r.to}
                  {r.wire ? ` · ${pick(L.wire)}: ${r.wire}` : ""}
                </AppText>
                {!!r.note && <AppText tone="muted">{r.note}</AppText>}
              </View>
            ))}
          </Block>
        )}
        {!!c.steps?.length && (
          <Block title={pick(L.steps)}>
            {c.steps.map((s, i) => (
              <AppText key={i}>
                {i + 1}. {s}
              </AppText>
            ))}
          </Block>
        )}
        {!!c.testCode && (
          <Block title={pick(L.testCode)}>
            <AppText selectable style={mono}>
              {c.testCode.code}
            </AppText>
            {!!c.testCode.expectedOutput && (
              <>
                <AppText tone="muted">{pick(L.expected)}</AppText>
                <AppText selectable style={mono}>
                  {c.testCode.expectedOutput}
                </AppText>
              </>
            )}
          </Block>
        )}
        {!!c.mistakes?.length && (
          <Block title={pick(L.mistakes)}>
            {c.mistakes.map((m, i) => (
              <AppText key={i}>• {m}</AppText>
            ))}
          </Block>
        )}
        {!!c.safety?.length && (
          <Block title={pick(L.safety)}>
            {c.safety.map((m, i) => (
              <AppText key={i} tone="danger">
                • {m}
              </AppText>
            ))}
          </Block>
        )}
        {c.keyPoints.length > 0 && (
          <Block title={pick(L.keyPoints)}>
            {c.keyPoints.map((k, i) => (
              <AppText key={i}>• {k}</AppText>
            ))}
          </Block>
        )}
        {!!c.checklist?.length && (
          <Block title={pick(L.checklist)}>
            {c.checklist.map((item, i) => {
              const on = ticked.includes(i);
              return (
                <Pressable
                  key={i}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  onPress={() => setTicked((all) => (on ? all.filter((x) => x !== i) : [...all, i]))}
                  style={kit.row}
                >
                  <AppText>{on ? "☑" : "☐"}</AppText>
                  <AppText style={{ flex: 1 }}>{item}</AppText>
                </Pressable>
              );
            })}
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
            <SourceList sources={resources} ar={ar} />
          </Block>
        )}
        <AppText weight="semibold">{pick(L.sources)}</AppText>
        {lesson.sources.length ? <SourceList sources={lesson.sources} ar={ar} /> : <AppText tone="muted">{pick(L.noSources)}</AppText>}
        <AppText tone="muted">
          {t("Prepared for the team", "جُهّز للفريق")} · {lesson.generatedAt.slice(0, 10)} · {lesson.requestedBy.fullName}
        </AppText>
      </View>
    </Panel>
  );
}

/** Stored team lessons, revisitable at any time without AI; each opens the lesson screen. */
export function LessonLibrary({ workspaceId, onOpen }: { workspaceId: string; onOpen: (context: LessonRouteContext) => void }) {
  const t = useCopy();
  const ar = useLanguage().language === "ar";
  const api = useLessonsApi(workspaceId);
  const [items, setItems] = useState<LearningLessonSummary[] | null>(null);
  const [error, setError] = useState("");
  return (
    <Panel title={t("Saved lessons", "الدروس المحفوظة")}>
      {!items ? (
        <Button
          title={t("Show saved lessons", "عرض الدروس المحفوظة")}
          size="sm"
          variant="tertiary"
          onPress={() => api.library().then(setItems, (e) => setError(learningError(e, ar)))}
        />
      ) : !items.length ? (
        <AppText tone="muted">{t("No lessons yet. Open topics from any task.", "لا توجد دروس بعد. افتح مواضيع من أي مهمة.")}</AppText>
      ) : (
        <View style={kit.wrap}>
          {items.map((item) => (
            <Button
              key={item.topicKey}
              title={item.title}
              size="sm"
              variant="tertiary"
              onPress={() => onOpen({ topicKey: item.topicKey })}
            />
          ))}
        </View>
      )}
      {!!error && <AppText tone="danger">{error}</AppText>}
    </Panel>
  );
}
