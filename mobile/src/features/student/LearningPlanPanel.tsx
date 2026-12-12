import { useCallback, useEffect, useMemo, useState } from "react";
import { AppState, Linking, View } from "react-native";
import { AppText, Button, ProgressBar } from "@/components";
import { TouchTarget as Pressable } from "@/components/TouchTarget";
import { Chips, Field, Panel, kit, useCopy } from "@/components/MobileKit";
import { authClient } from "@/features/auth/client";
import { useLanguage } from "@/i18n";
import { colors } from "@/theme";
import { LessonLibrary, TaskLearning } from "./TaskLearningPanel";
import {
  aiUnavailable,
  categoryLabels,
  learningError,
  learningPlanApi,
  progressSummary,
  statusLabels,
  warningText,
} from "../../../../shared/learning-hub/client";
import {
  resolveSources,
  safeUrl,
  sourceName,
  weekStateLabels,
  weekSummaries,
  type LessonRouteContext,
} from "../../../../shared/learning-hub/lesson-view";
import type {
  LearningPlanState,
  LearningPlanTask,
  LearningSource,
  PlanTaskCategory,
  PlanTaskStatus,
} from "../../../../shared/contracts/learning-hub";

type TaskForm = {
  id?: string;
  week: string;
  title: string;
  description: string;
  category: PlanTaskCategory;
};

/** Weekly Plan section on mobile: draft, discussion, approval (double confirmation), progress and rescheduling. */
export function LearningPlanPanel({
  workspaceId,
  archived,
  focus,
  onOpenLesson,
}: {
  workspaceId: string;
  archived: boolean;
  /** Week to expand again when returning from a lesson. */
  focus?: { week?: number; taskId?: string };
  onOpenLesson: (context: LessonRouteContext) => void;
}) {
  const t = useCopy();
  const ar = useLanguage().language === "ar";
  const api = useMemo(
    () =>
      learningPlanApi(
        (path, method, body) => authClient.authorizedRequest(path, method, body),
        workspaceId,
      ),
    [workspaceId],
  );
  const [state, setState] = useState<LearningPlanState | null>(null);
  const [view, setView] = useState<"approved" | "draft">("approved");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [form, setForm] = useState<TaskForm | null>(null);
  const [replace, setReplace] = useState<{ step: 1 | 2; token?: string } | null>(null);
  // Weeks are collapsed by default; the panel stays mounted under a lesson, so the opened week stays expanded.
  const [openWeeks, setOpenWeeks] = useState<number[]>(focus?.week ? [focus.week] : []);

  useEffect(() => {
    let active = true;
    api.state().then(
      (next) => {
        if (!active) return;
        setState(next);
        setView(next.approved ? "approved" : "draft");
      },
      (e) => active && setError(learningError(e, ar)),
    );
    return () => {
      active = false;
    };
  }, [api, ar]);

  // Keep shared team progress in sync while the approved plan is open.
  useEffect(() => {
    if (view !== "approved" || busy) return;
    const timer = setInterval(() => {
      if (AppState.currentState === "active")
        api.state().then(
          (next) =>
            setState((current) => (current?.draft ? { ...next, draft: current.draft } : next)),
          () => undefined,
        );
    }, 30000);
    return () => clearInterval(timer);
  }, [api, view, busy]);

  const run = useCallback(
    async (action: () => Promise<LearningPlanState>, after?: (next: LearningPlanState) => void) => {
      setBusy(true);
      setError("");
      try {
        const next = await action();
        setState(next);
        after?.(next);
      } catch (e) {
        setError(learningError(e, ar));
        api.state().then(setState, () => undefined);
      } finally {
        setBusy(false);
      }
    },
    [api, ar],
  );

  if (!state)
    return (
      <Panel>
        <AppText tone={error ? "danger" : "muted"}>
          {error || t("Loading…", "جارٍ التحميل…")}
        </AppText>
      </Panel>
    );
  const { approved, draft, ai, requirements } = state;
  const shown = view === "draft" ? draft : approved;
  const canPlan = requirements.adopted && requirements.semester && !archived;
  const saveTask = () => {
    if (!form || !draft) return;
    const input = {
      week: Number(form.week),
      title: form.title.trim(),
      description: form.description,
      category: form.category,
    };
    void run(
      () =>
        form.id
          ? api.updateTask(draft.revision, form.id, input)
          : api.addTask(draft.revision, input),
      () => setForm(null),
    );
  };

  return (
    <View style={kit.stack}>
      <Panel title={t("Weekly plan", "الخطة الأسبوعية")}>
        {approved && draft && (
          <Chips
            accessibilityLabel={t("Plan version", "نسخة الخطة")}
            value={view}
            onChange={(v) => setView(v as "approved" | "draft")}
            options={[
              { id: "approved", label: t("Approved plan", "الخطة المعتمدة") },
              { id: "draft", label: t("Draft", "المسودة") },
            ]}
          />
        )}
        {!requirements.adopted && (
          <AppText tone="muted">
            {t(
              "Adopt an analyzed project in Overview before planning.",
              "اعتمد مشروعًا محللًا من النظرة العامة قبل التخطيط.",
            )}
          </AppText>
        )}
        {!requirements.semester && (
          <AppText tone="muted">
            {t(
              "The Department Head has not set the semester dates yet.",
              "لم يحدد رئيس القسم مواعيد الفصل بعد.",
            )}
          </AppText>
        )}
        {!ai.available && <AppText tone="muted">{aiUnavailable(ai.reason, ar)}</AppText>}
        {!!error && (
          <View style={kit.error}>
            <AppText tone="danger">{error}</AppText>
          </View>
        )}
        {!draft && canPlan && (
          <Button
            title={
              busy
                ? t("Planning…", "جارٍ التخطيط…")
                : approved
                  ? t("Start a new draft", "بدء مسودة جديدة")
                  : t("Generate draft plan", "إنشاء مسودة الخطة")
            }
            disabled={busy || !ai.available}
            onPress={() =>
              void run(
                () => api.generate(),
                () => setView("draft"),
              )
            }
          />
        )}
        {!approved && !draft && !canPlan && (
          <AppText tone="muted">{t("No plan yet.", "لا توجد خطة بعد.")}</AppText>
        )}
      </Panel>

      {shown?.status === "DRAFT" && !archived && (
        <Panel title={t("Discuss the draft", "ناقش المسودة")}>
          {shown.messages.map((m) => (
            <AppText key={m.id} tone={m.role === "ASSISTANT" ? undefined : "muted"}>
              {m.role === "ASSISTANT" ? t("Planner", "المخطط") : m.author?.fullName}: {m.body}
            </AppText>
          ))}
          <Field
            label={t("Message to the planner", "رسالة إلى المخطط")}
            value={message}
            maxLength={2000}
            onChangeText={setMessage}
          />
          <View style={kit.wrap}>
            <Button
              title={t("Send", "إرسال")}
              size="sm"
              disabled={busy || !message.trim() || !ai.available}
              onPress={() =>
                void run(
                  () => api.discuss(shown.revision, message),
                  () => setMessage(""),
                )
              }
            />
            <Button
              title={t("Add task", "إضافة مهمة")}
              size="sm"
              variant="secondary"
              disabled={busy}
              onPress={() =>
                setForm({
                  week: String(shown.currentWeek),
                  title: "",
                  description: "",
                  category: "HARDWARE",
                })
              }
            />
            <Button
              title={t("Approve for the team", "اعتماد للفريق")}
              size="sm"
              disabled={busy}
              onPress={() =>
                approved
                  ? setReplace({ step: 1 })
                  : void run(
                      () => api.approve(shown.revision),
                      () => setView("approved"),
                    )
              }
            />
            <Button
              title={t("Discard draft", "حذف المسودة")}
              size="sm"
              variant="tertiary"
              disabled={busy}
              onPress={() =>
                void run(
                  () => api.discard(shown.revision),
                  (n) => setView(n.approved ? "approved" : "draft"),
                )
              }
            />
          </View>
          {replace && (
            <View style={kit.error}>
              <AppText weight="semibold">
                {replace.step === 1
                  ? t("Replace the approved plan for everyone?", "استبدال الخطة المعتمدة للجميع؟")
                  : t(
                      "Final confirmation: the current plan and its progress will be removed.",
                      "تأكيد نهائي: ستُحذف الخطة الحالية وتقدمها.",
                    )}
              </AppText>
              <View style={kit.wrap}>
                <Button
                  title={
                    replace.step === 1
                      ? t("Continue", "متابعة")
                      : t("Replace approved plan", "استبدال الخطة المعتمدة")
                  }
                  size="sm"
                  variant="danger"
                  disabled={busy}
                  onPress={async () => {
                    if (replace.step === 1) {
                      setBusy(true);
                      try {
                        const confirmation = await api.confirmReplacement(shown.revision);
                        setReplace({ step: 2, token: confirmation.replaceToken });
                      } catch (e) {
                        setError(learningError(e, ar));
                        setReplace(null);
                      } finally {
                        setBusy(false);
                      }
                    } else
                      void run(
                        () => api.approve(shown.revision, replace.token),
                        () => {
                          setReplace(null);
                          setView("approved");
                        },
                      );
                  }}
                />
                <Button
                  title={t("Cancel", "إلغاء")}
                  size="sm"
                  variant="tertiary"
                  onPress={() => setReplace(null)}
                />
              </View>
            </View>
          )}
        </Panel>
      )}

      {form && draft && (
        <Panel title={form.id ? t("Edit task", "تعديل المهمة") : t("Add task", "إضافة مهمة")}>
          <Field
            label={t("Title", "العنوان")}
            value={form.title}
            maxLength={200}
            onChangeText={(title) => setForm({ ...form, title })}
          />
          <Field
            label={t("Description", "الوصف")}
            value={form.description}
            maxLength={2000}
            multiline
            onChangeText={(description) => setForm({ ...form, description })}
          />
          <Field
            label={t("Week", "الأسبوع")}
            value={form.week}
            keyboardType="number-pad"
            onChangeText={(week) => setForm({ ...form, week })}
          />
          <Chips
            accessibilityLabel={t("Category", "الفئة")}
            value={form.category}
            onChange={(c) => setForm({ ...form, category: c as PlanTaskCategory })}
            options={(Object.keys(categoryLabels) as PlanTaskCategory[]).map((c) => ({
              id: c,
              label: categoryLabels[c][ar ? 1 : 0],
            }))}
          />
          <View style={kit.wrap}>
            <Button
              title={t("Save task", "حفظ المهمة")}
              size="sm"
              disabled={busy || !form.title.trim() || !Number(form.week)}
              onPress={saveTask}
            />
            <Button
              title={t("Cancel", "إلغاء")}
              size="sm"
              variant="tertiary"
              onPress={() => setForm(null)}
            />
          </View>
        </Panel>
      )}

      {shown?.status === "APPROVED" && (
        <Panel tint={colors.primaryWash}>
          <AppText tone="muted">
            {t("Approved by", "اعتمدها")} {shown.approvedBy?.fullName} · {t("Week", "الأسبوع")}{" "}
            {shown.currentWeek}/{shown.weeks.length}
          </AppText>
          <AppText weight="semibold">{progressSummary(shown.progress, ar)}</AppText>
          <AppText tone="muted">
            {t(
              "Progress is self-reported by the team; physical work is not verified.",
              "التقدم يسجّله الفريق بنفسه؛ لا يتم التحقق من التنفيذ الفعلي.",
            )}
          </AppText>
          {shown.progress.overdue > 0 && (
            <AppText tone="danger" accessibilityRole="alert">
              {t("Overdue", "متأخرة")}:{" "}
              {shown.tasks
                .filter((task) => task.overdue)
                .map((task) => `${task.key} ${task.title}`)
                .join(" · ")}
            </AppText>
          )}
          {!!shown.summary && <AppText>{shown.summary}</AppText>}
          {shown.reschedule ? (
            <>
              <AppText variant="heading">
                {t("Proposed rescheduling", "إعادة جدولة مقترحة")}
              </AppText>
              <AppText>{shown.reschedule.reason}</AppText>
              {shown.reschedule.moves.map((m) => (
                <AppText key={m.taskKey}>
                  {m.taskKey}: {m.fromWeek} → {m.toWeek}
                </AppText>
              ))}
              {!archived && (
                <View style={kit.wrap}>
                  <Button
                    title={t("Apply", "تطبيق")}
                    size="sm"
                    disabled={busy}
                    onPress={() => void run(() => api.applyReschedule(shown.revision))}
                  />
                  <Button
                    title={t("Discard", "تجاهل")}
                    size="sm"
                    variant="tertiary"
                    disabled={busy}
                    onPress={() => void run(() => api.discardReschedule(shown.revision))}
                  />
                </View>
              )}
            </>
          ) : (
            !archived && (
              <Button
                title={t(
                  "Propose rescheduling of unfinished tasks",
                  "اقتراح إعادة جدولة المهام غير المنجزة",
                )}
                size="sm"
                variant="secondary"
                disabled={busy || !ai.available}
                onPress={() => void run(() => api.reschedule(shown.revision))}
              />
            )
          )}
        </Panel>
      )}

      {shown && shown.warnings.length > 0 && (
        <Panel title={t("Dependency warnings", "تنبيهات الاعتماديات")}>
          <AppText tone="muted">
            {t(
              "Warnings never block access to any week or task.",
              "التنبيهات لا تمنع الوصول إلى أي أسبوع أو مهمة.",
            )}
          </AppText>
          {shown.warnings.map((w) => (
            <AppText key={`${w.taskKey}-${w.dependsOn}`}>{warningText(w, ar)}</AppText>
          ))}
        </Panel>
      )}

      {shown?.status === "APPROVED" && <LessonLibrary workspaceId={workspaceId} onOpen={onOpenLesson} />}

      {shown &&
        weekSummaries(shown).map((week) => {
          const open = openWeeks.includes(week.week);
          return (
            <Panel key={week.week}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${t("Week", "الأسبوع")} ${week.week}`}
                accessibilityState={{ expanded: open }}
                onPress={() =>
                  setOpenWeeks((all) => (open ? all.filter((w) => w !== week.week) : [...all, week.week]))
                }
                style={{ gap: 6 }}
              >
                <View style={kit.row}>
                  <AppText weight="semibold">
                    {t("Week", "الأسبوع")} {week.week}
                  </AppText>
                  {week.current && <AppText tone="primary">{t("Now", "الآن")}</AppText>}
                  {week.overdue > 0 && (
                    <AppText tone="danger">
                      {week.overdue} {t("overdue", "متأخرة")}
                    </AppText>
                  )}
                  {!week.current && !week.overdue && (
                    <AppText tone="muted">{weekStateLabels[week.state][ar ? 1 : 0]}</AppText>
                  )}
                  <AppText tone="muted" style={{ marginStart: "auto" }}>
                    {open ? "▲" : "▼"}
                  </AppText>
                </View>
                <AppText tone="muted">
                  {week.startsOn} – {week.endsOn}
                </AppText>
                {!!week.goal && <AppText numberOfLines={open ? undefined : 2}>{week.goal}</AppText>}
                <View style={kit.row}>
                  <ProgressBar value={week.percent} style={{ flex: 1 }} />
                  <AppText tone="muted">
                    {week.done}/{week.total}
                  </AppText>
                </View>
              </Pressable>
              {open && (
                <>
                  {!!week.milestone && (
                    <AppText weight="semibold">
                      {t("Milestone", "محطة")}: {week.milestone}
                    </AppText>
                  )}
                  {shown.tasks
                    .filter((task) => task.week === week.week)
                    .map((task) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        sources={shown.sources}
                        approved={shown.status === "APPROVED"}
                        disabled={busy || archived}
                        workspaceId={workspaceId}
                        archived={archived}
                        onOpenLesson={onOpenLesson}
                        onStatus={(status) => void run(() => api.setStatus(task.id, status, task.status))}
                        onEdit={() =>
                          setForm({
                            id: task.id,
                            week: String(task.week),
                            title: task.title,
                            description: task.description,
                            category: task.category,
                          })
                        }
                        onRemove={() => void run(() => api.removeTask(shown.revision, task.id))}
                      />
                    ))}
                </>
              )}
            </Panel>
          );
        })}

      {shown && shown.sources.length > 0 && (
        <Panel title={t("Sources used", "المصادر المستخدمة")}>
          {shown.sources.map((s) => {
            const url = safeUrl(s.url);
            return url ? (
              <Button
                key={s.id}
                title={sourceName(s, ar)}
                size="sm"
                variant="tertiary"
                onPress={() => void Linking.openURL(url)}
              />
            ) : (
              <AppText key={s.id} tone="muted">
                {sourceName(s, ar)}
              </AppText>
            );
          })}
        </Panel>
      )}
    </View>
  );
}

function TaskRow({
  task,
  sources,
  workspaceId,
  archived,
  approved,
  disabled,
  onStatus,
  onEdit,
  onRemove,
  onOpenLesson,
}: {
  task: LearningPlanTask;
  sources: LearningSource[];
  onOpenLesson: (context: LessonRouteContext) => void;
  workspaceId: string;
  archived: boolean;
  approved: boolean;
  disabled: boolean;
  onStatus: (status: PlanTaskStatus) => void;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const t = useCopy();
  const ar = useLanguage().language === "ar";
  return (
    <View style={kit.badge}>
      <AppText weight="semibold">
        {task.key} · {task.title}
      </AppText>
      {task.overdue && <AppText tone="danger">{t("Overdue", "متأخرة")}</AppText>}
      <AppText tone="muted">
        {categoryLabels[task.category][ar ? 1 : 0]}
        {task.dependsOn.length ? ` · ${t("After", "بعد")} ${task.dependsOn.join(", ")}` : ""}
      </AppText>
      {!!task.description && <AppText>{task.description}</AppText>}
      {!!task.learningFocus && (
        <AppText tone="muted">
          {t("Learn", "تعلّم")}: {task.learningFocus}
        </AppText>
      )}
      {task.sourceRefs.length > 0 && (
        <AppText tone="muted">
          {t("Sources", "المصادر")}:{" "}
          {resolveSources(task.sourceRefs, sources)
            .map((s) => sourceName(s, ar))
            .join(" · ")}
        </AppText>
      )}
      {approved ? (
        <Chips
          accessibilityLabel={`${task.key} ${t("status", "الحالة")}`}
          value={task.status}
          onChange={(s) => !disabled && onStatus(s as PlanTaskStatus)}
          options={(Object.keys(statusLabels) as PlanTaskStatus[]).map((s) => ({
            id: s,
            label: statusLabels[s][ar ? 1 : 0],
          }))}
        />
      ) : null}
      {approved && (
        <View style={kit.wrap}>
          <Button
            title={
              task.status === "DONE"
                ? t("Undo completion", "تراجع عن الإنجاز")
                : t("Mark done", "تم الإنجاز")
            }
            size="sm"
            variant={task.status === "DONE" ? "tertiary" : "soft"}
            disabled={disabled}
            onPress={() => onStatus(task.status === "DONE" ? "TODO" : "DONE")}
          />
          {!!task.completedBy && <AppText tone="muted">{task.completedBy.fullName}</AppText>}
        </View>
      )}
      {approved ? (
        <TaskLearning
          workspaceId={workspaceId}
          taskId={task.id}
          week={task.week}
          canStart={task.status === "TODO"}
          archived={archived}
          onStart={() => onStatus("IN_PROGRESS")}
          onOpen={onOpenLesson}
        />
      ) : (
        !disabled && (
          <View style={kit.wrap}>
            <Button title={t("Edit", "تعديل")} size="sm" variant="tertiary" onPress={onEdit} />
            <Button title={t("Remove", "إزالة")} size="sm" variant="tertiary" onPress={onRemove} />
          </View>
        )
      )}
    </View>
  );
}
