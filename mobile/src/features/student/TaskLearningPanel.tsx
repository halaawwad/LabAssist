import { useEffect, useMemo, useRef, useState } from "react";
import { Linking, View } from "react-native";
import { AppText, Button } from "@/components";
import { Panel, kit, useCopy } from "@/components/MobileKit";
import { authClient } from "@/features/auth/client";
import { useLanguage } from "@/i18n";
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
        (path, method, body) => authClient.authorizedRequest(path, method, body),
        workspaceId,
      ),
    [workspaceId],
  );

/** Optional learning before a task (mobile parity with web): choose topics, or skip and start. */
export function TaskLearning({
  workspaceId,
  taskId,
  canStart,
  archived,
  onStart,
}: {
  workspaceId: string;
  taskId: string;
  canStart: boolean;
  archived: boolean;
  onStart: () => void;
}) {
  const t = useCopy();
  const ar = useLanguage().language === "ar";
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
      <Button
        title={t("Learn before this task", "تعلّم قبل هذه المهمة")}
        size="sm"
        variant="tertiary"
        onPress={() => void load()}
      />
    );
  return (
    <View style={kit.stack} accessibilityLabel={t("Learning topics", "مواضيع التعلم")}>
      <AppText tone="muted">
        {t(
          "Optional: choose topics to study, or skip and start the task.",
          "اختياري: اختر مواضيع لدراستها، أو تخطَّ وابدأ المهمة.",
        )}
      </AppText>
      {!topics && !error && <AppText tone="muted">{t("Loading…", "جارٍ التحميل…")}</AppText>}
      <View style={kit.wrap}>
        {topics?.topics.map((topic) => {
          const on = selected.includes(topic.key);
          return (
            <Button
              key={topic.key}
              size="sm"
              variant={on ? "soft" : "tertiary"}
              accessibilityState={{ selected: on }}
              title={`${on ? "✓ " : ""}${(ar && topic.titleAr) || topic.title} · ${topicKindLabels[topic.kind][ar ? 1 : 0]}${topic.lesson === "READY" ? ` · ${t("saved", "محفوظ")}` : ""}`}
              onPress={() =>
                setSelected((all) =>
                  on ? all.filter((k) => k !== topic.key) : [...all, topic.key],
                )
              }
            />
          );
        })}
      </View>
      {topics && !topics.ai.available && (
        <AppText tone="muted">
          {aiUnavailable(topics.ai.reason, ar)}{" "}
          {t("Saved lessons still open.", "الدروس المحفوظة ما زالت متاحة.")}
        </AppText>
      )}
      {!!error && (
        <AppText tone="danger" accessibilityRole="alert">
          {error}
        </AppText>
      )}
      <View style={kit.wrap}>
        <Button
          title={
            loading
              ? t("Preparing lessons…", "جارٍ تجهيز الدروس…")
              : t("Open selected", "افتح المحدد")
          }
          size="sm"
          disabled={!selected.length || loading}
          onPress={() => void openSelected()}
        />
        {canStart && !archived && (
          <Button
            title={t("Skip & start task", "تخطَّ وابدأ المهمة")}
            size="sm"
            variant="tertiary"
            onPress={() => {
              setOpen(false);
              onStart();
            }}
          />
        )}
        <Button
          title={t("Close", "إغلاق")}
          size="sm"
          variant="tertiary"
          onPress={() => setOpen(false)}
        />
      </View>
      {Object.values(lessons).map((state) =>
        state.lesson ? (
          <LessonView key={state.topicKey} lesson={state.lesson} />
        ) : (
          <AppText key={state.topicKey} tone="muted" accessibilityRole="text">
            {state.status === "GENERATING"
              ? t("Another member is preparing this lesson…", "يقوم عضو آخر بتجهيز هذا الدرس…")
              : t("The lesson could not be prepared. Try again.", "تعذّر تجهيز الدرس. حاول مجددًا.")}
          </AppText>
        ),
      )}
    </View>
  );
}

export function LessonView({ lesson }: { lesson: LearningLesson }) {
  const t = useCopy();
  const ar = useLanguage().language === "ar";
  return (
    <View style={kit.badge} accessibilityLabel={lesson.title}>
      <AppText variant="heading">{lesson.title}</AppText>
      {!!lesson.content.overview && <AppText selectable>{lesson.content.overview}</AppText>}
      {lesson.content.sections.map((s, i) => (
        <View key={i} style={kit.stack}>
          <AppText tone="muted">{lessonSectionLabels[s.kind][ar ? 1 : 0]}</AppText>
          <AppText weight="semibold">{s.heading}</AppText>
          <AppText selectable>{s.body}</AppText>
          {!!s.code && (
            <AppText selectable style={{ fontFamily: "monospace", writingDirection: "ltr" }}>
              {s.code}
            </AppText>
          )}
          {s.sourceRefs.length > 0 && (
            <AppText tone="muted">{s.sourceRefs.map((r) => `[${r}]`).join(" ")}</AppText>
          )}
        </View>
      ))}
      {lesson.content.keyPoints.map((k) => (
        <AppText key={k}>• {k}</AppText>
      ))}
      <AppText weight="semibold">{t("Sources", "المصادر")}</AppText>
      {lesson.sources.length ? (
        lesson.sources.map((s) =>
          s.url ? (
            <Button
              key={s.id}
              title={`[${s.id}] ${s.title}`}
              size="sm"
              variant="tertiary"
              onPress={() => void Linking.openURL(s.url!)}
            />
          ) : (
            <AppText key={s.id} tone="muted">
              [{s.id}] {s.title}
            </AppText>
          ),
        )
      ) : (
        <AppText tone="muted">
          {t(
            "No stored source was cited; verify values in the datasheet.",
            "لم يُستشهد بمصدر مخزّن؛ تحقّق من القيم في ورقة البيانات.",
          )}
        </AppText>
      )}
      <AppText tone="muted">
        {t("Prepared for the team", "جُهّز للفريق")} · {lesson.generatedAt.slice(0, 10)} ·{" "}
        {lesson.requestedBy.fullName}
      </AppText>
    </View>
  );
}

/** Stored team lessons, revisitable at any time without AI. */
export function LessonLibrary({ workspaceId }: { workspaceId: string }) {
  const t = useCopy();
  const ar = useLanguage().language === "ar";
  const api = useLessonsApi(workspaceId);
  const [items, setItems] = useState<LearningLessonSummary[] | null>(null);
  const [shown, setShown] = useState<LearningLesson | null>(null);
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
        <AppText tone="muted">
          {t(
            "No lessons yet. Open topics from any task.",
            "لا توجد دروس بعد. افتح مواضيع من أي مهمة.",
          )}
        </AppText>
      ) : (
        <View style={kit.wrap}>
          {items.map((item) => (
            <Button
              key={item.topicKey}
              title={item.title}
              size="sm"
              variant="tertiary"
              onPress={() =>
                api.lesson(item.topicKey).then(
                  (state) => setShown(state.lesson),
                  (e) => setError(learningError(e, ar)),
                )
              }
            />
          ))}
        </View>
      )}
      {!!error && <AppText tone="danger">{error}</AppText>}
      {shown && <LessonView lesson={shown} />}
    </Panel>
  );
}
